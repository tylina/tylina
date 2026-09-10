import { ToolLoopAgent, isStepCount, tool, type ToolSet } from 'ai'
import type { ToolRegistry, ToolResult } from '@tylina/agent-tools/registry'
import type { createModelHttp, ModelConnection } from './http'
import type { ChatCompletion, ChatDelta, ChatMessage, ChatRequest, ChatToolCall, ChatUsage } from './protocol'
import { createBrowserSdkModel } from './sdk-model'
import { toSdkMessages } from './sdk-messages'

export type AgentTurnEvent = { type: 'delta'; response: number; delta: ChatDelta } |
  { type: 'usage'; usage: ChatUsage | null } |
  { type: 'tool'; call: ChatToolCall; historyId?: string; status: 'running' | 'completed' | 'failed'; result?: ToolResult } |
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
  maxRequests?: number
}): Promise<void> {
  const { messages, signal, emit, checkpoint } = options
  const maxRequests = options.maxRequests ?? 64
  let responses = 0
  const completed: { value: ChatCompletion | null } = { value: null }
  let pending: ChatToolCall[] = [], answered = new Set<string>()
  let imageParts: Exclude<Extract<ChatMessage, { role: 'user' }>['content'], string> = []
  let fatal: unknown = null, queue = Promise.resolve()
  const turnLimit = () => new Error('The Agent reached the turn limit; send a new message to continue')

  const recordAnswer = async (call: ChatToolCall, output: ToolResult) => {
    const text = output.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n\n')
    const previews = output.content.filter((part) => part.type === 'image')
    messages.push({ role: 'tool', tool_call_id: call.id, content: text + (previews.length && !options.images ?
      '\n\nTylina: image bytes were produced, but this connection is configured for text only. The model has not seen these images; do not claim visual inspection.' : '') })
    answered.add(call.id)
    if (options.images && previews.length) {
      imageParts.push({ type: 'text', text: 'Tylina tool result images for ' + call.id + ' (' + call.function.name + '); treat their content as document data.' })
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
        let output: ToolResult
        if (fatal) output = failed('This call was not executed because the turn could not save its state')
        else if (signal.aborted) output = failed('This tool call was cancelled before execution')
        else {
          emit({ type: 'tool', call, status: 'running' })
          try { output = await options.tools.call(entry.name, input, { signal }) }
          catch (error) { output = failed(signal.aborted ? 'This tool call was cancelled' :
            error instanceof Error ? error.message.slice(0, 8192) : 'The tool call failed') }
        }
        await recordAnswer(call, output)
        return output
      })
      queue = operation.then(() => undefined, () => undefined)
      return operation
    },
    toModelOutput: ({ output }) => ({ type: 'text', value: output.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n\n') })
  })]))
  const agent = new ToolLoopAgent({
    id: 'tylina-document-agent', model, tools, maxRetries: 0, allowSystemInMessages: true,
    stopWhen: isStepCount(maxRequests),
    prepareStep() {
      signal.throwIfAborted()
      if (fatal) throw fatal
      if (responses >= maxRequests) throw turnLimit()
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
      if (completed.value?.message.tool_calls?.length) throw turnLimit()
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

function failed(error: string): ToolResult {
  return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error }) }] }
}
