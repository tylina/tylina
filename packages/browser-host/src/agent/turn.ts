import { ToolLoopAgent, tool, type ToolSet } from 'ai'
import { type ToolRegistry, type ToolResult } from '@tylina/agent-tools/registry'
import type { ToolBatchCall } from '@tylina/agent-tools/batch-dependencies'
import type { createModelHttp, ModelConnection } from './http'
import type { ChatCompletion, ChatDelta, ChatMessage, ChatRequest, ChatToolCall, ChatUsage } from './protocol'
import { createBrowserSdkModel } from './sdk-model'
import { toSdkMessages, toSdkToolOutput } from './sdk-messages'
import { renderAgentToolContent, toolResultImagesLabel } from './tool-result-content'

export type AgentTurnEvent = { type: 'delta'; response: number; delta: ChatDelta } |
  { type: 'usage'; usage: ChatUsage | null } |
  { type: 'tool'; call: ChatToolCall; historyId?: string; status: 'running' | 'completed' | 'failed'; result?: ToolResult } |
  { type: 'image-delivery'; historyIds?: string[]; toolCallIds?: string[] } |
  { type: 'verification'; instruction: string }

/** AI SDK owns the Agent loop; Tylina owns durable receipts and canonical document transactions. */
export async function runAgentTurn(options: {
  http: ReturnType<typeof createModelHttp>
  connection: ModelConnection
  request: Omit<ChatRequest, 'messages' | 'tools'>
  messages: ChatMessage[]
  tools: ToolRegistry
  signal: AbortSignal
  images: boolean
  emit(event: AgentTurnEvent): void
  checkpoint(): Promise<void>
  verifyCompletion(): Promise<string | null>
}): Promise<void> {
  const { messages, signal, emit, checkpoint } = options
  let responses = 0
  const completed: { value: ChatCompletion | null } = { value: null }
  let pending: ChatToolCall[] = [], answered = new Set<string>()
  let imageParts: Exclude<Extract<ChatMessage, { role: 'user' }>['content'], string> = []
  let fatal: unknown = null, queue = Promise.resolve()

  const recordAnswer = async (call: ChatToolCall, output: ToolResult) => {
    const previews = output.content.filter((part) => part.type === 'image')
    messages.push({ role: 'tool', tool_call_id: call.id,
      content: renderAgentToolContent(output.content, options.images),
      ...(output.isError ? { isError: true as const } : {}) })
    answered.add(call.id)
    if (options.images && previews.length) {
      imageParts.push({ type: 'text', text: toolResultImagesLabel(call.id, call.function.name, previews.length) })
      for (const preview of previews) imageParts.push({ type: 'image_url', image_url: { url: 'data:' + preview.mimeType + ';base64,' + preview.data } })
    }
    const structured = output.structuredContent as { valid?: boolean; available?: boolean; status?: string } | undefined
    emit({ type: 'tool', call, status: output.isError || structured?.valid === false || structured?.available === false ||
      structured?.status === 'failed' || structured?.status === 'unavailable' ? 'failed' : 'completed', result: output })
    try { await checkpoint() } catch (error) { fatal ??= error; throw error }
  }
  const completeMissing = async (reason: string) => {
    for (const call of pending) {
      if (answered.has(call.id)) continue
      await recordAnswer(call, failed(reason)).catch((error) => { fatal ??= error })
    }
  }
  const model = createBrowserSdkModel({ ...options,
    onDelta: (delta) => emit({ type: 'delta', response: responses, delta }),
    onUsage: (usage) => emit({ type: 'usage', usage }),
    onImageDelivery: (toolCallIds) => {
      if (toolCallIds.length) emit({ type: 'image-delivery', toolCallIds })
    },
    async onResponse(result) {
      signal.throwIfAborted()
      if (!['stop', 'tool_calls'].includes(result.finishReason)) throw new Error(result.finishReason === 'length'
        ? 'The model reached its output limit before completing the turn' : result.finishReason === 'content_filter'
          ? 'The model declined this response' : 'The model interrupted its response; try again')
      const assistantIndex = messages.length
      messages.push(result.message)
      try { await checkpoint() }
      catch (error) { messages.splice(assistantIndex); fatal ??= error; throw error }
      responses++
      completed.value = result
      pending = result.message.tool_calls ?? []
      answered = new Set()
      imageParts = []
    }
  })
  const tools: ToolSet = Object.fromEntries(options.tools.tools().map((entry) => [entry.name, tool({
    description: entry.description, inputSchema: entry.inputSchema,
    execute(input, { toolCallId }) {
      // The SDK can schedule a batch concurrently. Canonical document tools run in source order.
      const operation = queue.then(async () => {
        const call = pending.find((call) => call.id === toolCallId)
        if (!call) throw new Error('The tool request was not durably recorded')
        const currentIndex = pending.findIndex((candidate) => candidate.id === toolCallId)
        const batch: ToolBatchCall[] = pending.map((candidate, index) => ({
          id: candidate.id,
          name: candidate.function.name,
          input: index === currentIndex ? input : parseToolArguments(candidate.function.arguments)
        }))
        let output: ToolResult
        if (fatal) output = failed('This call was not executed because the turn could not save its state')
        else if (signal.aborted) output = failed('This tool call was cancelled before execution')
        else {
          emit({ type: 'tool', call, status: 'running' })
          try { output = await options.tools.call(entry.name, input, {
            signal,
            batch: { calls: batch, currentIndex }
          }) }
          catch (error) { output = failed(signal.aborted ? 'This tool call was cancelled' :
            error instanceof Error ? error.message.slice(0, 8192) : 'The tool call failed') }
        }
        await recordAnswer(call, output)
        return output
      })
      queue = operation.then(() => undefined, () => undefined)
      return operation
    },
    toModelOutput: ({ output }) => toSdkToolOutput(
      output.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n\n'), output.isError)
  })]))
  const agent = new ToolLoopAgent({
    id: 'tylina-document-agent', model, tools, maxRetries: 0, allowSystemInMessages: true,
    prepareStep() {
      signal.throwIfAborted()
      if (fatal) throw fatal
      return { messages: toSdkMessages(messages, options.images) }
    },
    async onStepEnd() {
      await queue
      await completeMissing(signal.aborted ? 'This tool call was cancelled before execution' :
        'The tool call could not be executed. Check its name and arguments before trying again.')
      if (fatal) throw fatal
      if (imageParts.length) { messages.push({ role: 'user', content: imageParts }); imageParts = []; await checkpoint() }
    }
  })

  try {
    // Completion verification is a document contract, independent of the SDK's tool-loop stop condition.
    for (let verification = 0; verification <= 2; verification++) {
      signal.throwIfAborted()
      const result = await agent.stream({ messages: toSdkMessages(messages, options.images), abortSignal: signal })
      for await (const part of result.fullStream) if (part.type === 'error') throw part.error
      await queue
      if (fatal) throw fatal
      signal.throwIfAborted()
      if (completed.value?.message.tool_calls?.length) {
        throw new Error('The Agent stopped while tool calls were still pending')
      }
      const instruction = await options.verifyCompletion()
      signal.throwIfAborted()
      if (!instruction) return
      if (verification === 2) throw new Error('The Agent did not verify the final document; review the diagnostics before continuing')
      emit({ type: 'verification', instruction })
      messages.push({ role: 'system', content: 'Tylina completion check: ' + instruction })
      await checkpoint()
    }
  } finally {
    // An interrupted SDK stream must settle already-started mutations before the host saves its final outcome.
    await queue
    await completeMissing(signal.aborted ? 'This tool call was cancelled before execution' :
      'This call was not executed because the turn could not save its state')
    if (imageParts.length) { messages.push({ role: 'user', content: imageParts }); await checkpoint().catch(() => undefined) }
  }
}

function parseToolArguments(value: string): unknown {
  try { return JSON.parse(value) } catch { return value }
}

function failed(error: string): ToolResult {
  return { isError: true, content: [{ type: 'text', text: `Tool failed: ${error}` }] }
}
