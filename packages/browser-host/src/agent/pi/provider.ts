import { createProvider, type AssistantMessage, type Model, type ProviderStreams } from '@earendil-works/pi-ai'
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream'
import type { createModelHttp, ModelConnection } from '../http'
import type { ChatRequest, ChatUsage } from '../protocol'
import { projectPiRequestMessages } from './messages'
import { downsampleAgentImages } from '../model-images'

/** Pi owns durable intents and receipts; the existing transport owns HTTP validation and credentials. */
export function createBrowserPiProvider(options: {
  http: ReturnType<typeof createModelHttp>
  connection: ModelConnection
  model: Model<string>
  request: Omit<ChatRequest, 'messages' | 'tools'>
  signal: AbortSignal
  images: boolean
  beforeRequest?(): void | Promise<void>
  onImageDelivery?(toolCallIds: string[]): void
  onError?(error: unknown): void
  onUsage(usage: ChatUsage | null): void
}) {
  const stream: ProviderStreams['stream'] = (model, context, input) => {
    const output = createAssistantMessageEventStream()
    const signal = AbortSignal.any([options.signal, ...(input?.signal ? [input.signal] : [])])
    const partial: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      content: [], stopReason: 'pending', timestamp: Date.now(),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } }
    Object.assign(partial, { tylinaUsage: null })
    void (async () => {
      let usage: ChatUsage | null = null
      try {
        signal.throwIfAborted()
        if (model.id !== options.request.model) throw new Error('The requested Pi model changed during this response')
        await options.beforeRequest?.()
        signal.throwIfAborted()
        output.push({ type: 'start', partial })
        const positions = new Map<'content' | 'reasoning', number>()
        const projected = projectPiRequestMessages(
          context,
          options.images && model.input.includes('image')
        )
        // Pi owns session history and its native compaction/overflow recovery.
        // The provider adapter must not silently rewrite old prompts or tool
        // receipts before the harness sees them.
        const modelMessages = await downsampleAgentImages(projected.messages)
        const completed = await options.http.complete(options.connection, { ...options.request,
          messages: modelMessages, tools: context.tools?.map((tool) => ({
            type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters }
          })) }, { signal, onDelta(delta) {
            // A partial tool argument never becomes an executable Pi tool call.
            if (delta.kind === 'tool') return
            let index = positions.get(delta.kind)
            if (index === undefined) {
              index = partial.content.length; positions.set(delta.kind, index)
              partial.content.push(delta.kind === 'content' ? { type: 'text', text: '' } : { type: 'thinking', thinking: '' })
              output.push({ type: delta.kind === 'content' ? 'text_start' : 'thinking_start', contentIndex: index, partial })
            }
            const block = partial.content[index]
            if (block.type === 'text') { block.text += delta.text; output.push({ type: 'text_delta', contentIndex: index, delta: delta.text, partial }) }
            else if (block.type === 'thinking') { block.thinking += delta.text; output.push({ type: 'thinking_delta', contentIndex: index, delta: delta.text, partial }) }
          } })
        usage = completed.usage
        if (projected.deliveredImageToolCallIds.length) {
          options.onImageDelivery?.(projected.deliveredImageToolCallIds)
        }
        Object.assign(partial, { tylinaUsage: usage, ...(completed.message.responses_replay ? { tylinaResponsesReplay: completed.message.responses_replay } : {}) })
        if (!['stop', 'tool_calls'].includes(completed.finishReason)) throw new Error(completed.finishReason === 'length'
          ? 'The model reached its output limit before completing the turn' : 'The model interrupted its response; try again')
        signal.throwIfAborted()
        for (const [kind, index] of positions) {
          const block = partial.content[index]
          output.push({ type: kind === 'content' ? 'text_end' : 'thinking_end', contentIndex: index,
            content: block.type === 'text' ? block.text : block.type === 'thinking' ? block.thinking : '', partial })
        }
        // DeepSeek requires even an empty reasoning field to survive multi-step continuation.
        if (completed.message.reasoning_content !== undefined && !positions.has('reasoning')) {
          const contentIndex = partial.content.length
          partial.content.push({ type: 'thinking', thinking: '' })
          output.push({ type: 'thinking_start', contentIndex, partial })
          output.push({ type: 'thinking_end', contentIndex, content: '', partial })
        }
        const calls = (completed.message.tool_calls ?? []).map((call) => {
          const args: unknown = JSON.parse(call.function.arguments)
          if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('The model returned invalid tool arguments')
          return { type: 'toolCall' as const, id: call.id, name: call.function.name, arguments: args as Record<string, unknown> }
        })
        for (const toolCall of calls) {
          const contentIndex = partial.content.length; partial.content.push(toolCall)
          output.push({ type: 'toolcall_start', contentIndex, partial })
          output.push({ type: 'toolcall_end', contentIndex, toolCall, partial })
        }
        if (usage) Object.assign(partial.usage, { input: usage.input, output: usage.output, totalTokens: usage.total })
        partial.stopReason = completed.finishReason === 'tool_calls' ? 'toolUse' : 'stop'
        output.push({ type: 'done', reason: partial.stopReason, message: partial })
      } catch (error) {
        options.onError?.(error)
        partial.stopReason = signal.aborted ? 'aborted' : 'error'
        partial.errorMessage = error instanceof Error ? error.message : 'The model request failed'
        output.push({ type: 'error', reason: partial.stopReason, error: partial })
      } finally { options.onUsage(usage); output.end() }
    })()
    return output
  }
  return createProvider({ id: options.model.provider, models: [options.model],
    auth: { apiKey: { name: 'Browser connection', resolve: async () => ({ auth: {} }) } },
    api: { stream, streamSimple: stream } })
}
