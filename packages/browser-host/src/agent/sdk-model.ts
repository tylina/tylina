import type { createModelHttp, ModelConnection } from '@tylina/agent-harness/http'
import type { ChatCompletion, ChatDelta, ChatRequest, ChatUsage } from '@tylina/agent-harness/protocol'
import { fromSdkPrompt, type BrowserSdkModel } from './sdk-messages'
import { TOOL_RESULT_IMAGES_PREFIX } from '@tylina/agent-harness/tool-result-content'
import { downsampleAgentImages } from '@tylina/agent-harness/model-images'

/** AI SDK provider adapter preserving bounded HTTP, reasoning and complete-response validation. */
export function createBrowserSdkModel(options: {
  http: ReturnType<typeof createModelHttp>
  connection: ModelConnection
  request: Omit<ChatRequest, 'messages' | 'tools'>
  onDelta(delta: ChatDelta): void
  onUsage(usage: ChatUsage | null): void
  onImageDelivery?(toolCallIds: string[]): void
  onResponse(result: ChatCompletion): Promise<void>
}): BrowserSdkModel {
  const complete = async (input: Parameters<BrowserSdkModel['doStream']>[0], onDelta?: (delta: ChatDelta) => void) => {
    let result: ChatCompletion | undefined
    const projectedMessages = await downsampleAgentImages(fromSdkPrompt(input.prompt))
    try {
      result = await options.http.complete(options.connection, { ...options.request, messages: projectedMessages,
        tools: input.tools?.map((tool) => {
          if (tool.type !== 'function') throw new Error('This browser connection executes registered document tools')
          return { type: 'function', function: { name: tool.name, description: tool.description ?? '', parameters: tool.inputSchema } }
        }) }, { signal: input.abortSignal, onDelta })
      if (result) options.onImageDelivery?.(imageToolCallIds(projectedMessages))
    } finally { options.onUsage(result?.usage ?? null) }
    // The durable assistant request is a barrier before the SDK sees executable calls.
    await options.onResponse(result)
    return result
  }
  const finishReason = (result: ChatCompletion) => ({
    unified: result.finishReason === 'tool_calls' ? 'tool-calls' as const : 'stop' as const, raw: result.finishReason
  })
  const usage = (value: ChatUsage | null) => ({
    inputTokens: { total: value?.input, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: value?.output, text: undefined, reasoning: undefined }
  })
  return {
    specificationVersion: 'v4', provider: 'tylina-browser', modelId: options.request.model,
    supportedUrls: {},
    async doGenerate(input) {
      const result = await complete(input)
      return { warnings: [], usage: usage(result.usage), finishReason: finishReason(result), content: [
        ...(result.message.reasoning_content !== undefined ? [{ type: 'reasoning' as const, text: result.message.reasoning_content }] : []),
        ...(result.message.content ? [{ type: 'text' as const, text: result.message.content }] : []),
        ...(result.message.tool_calls ?? []).map((call) => ({ type: 'tool-call' as const, toolCallId: call.id,
          toolName: call.function.name, input: call.function.arguments }))
      ] }
    },
    async doStream(input) {
      return { stream: new ReadableStream({ async start(controller) {
        const started = new Set<'text' | 'reasoning'>()
        controller.enqueue({ type: 'stream-start', warnings: [] })
        try {
          const result = await complete(input, (delta) => {
            options.onDelta(delta)
            if (delta.kind === 'tool') return
            const kind = delta.kind === 'content' ? 'text' : 'reasoning'
            if (!started.has(kind)) { started.add(kind); controller.enqueue({ type: `${kind}-start`, id: kind }) }
            controller.enqueue({ type: `${kind}-delta`, id: kind, delta: delta.text })
          })
          for (const kind of started) controller.enqueue({ type: `${kind}-end`, id: kind })
          for (const call of result.message.tool_calls ?? []) controller.enqueue({ type: 'tool-call', toolCallId: call.id,
            toolName: call.function.name, input: call.function.arguments })
          controller.enqueue({ type: 'finish', finishReason: finishReason(result), usage: usage(result.usage) })
          controller.close()
        } catch (error) { controller.error(error) }
      } }) }
    }
  }
}

function imageToolCallIds(messages: ReturnType<typeof fromSdkPrompt>): string[] {
  const current = [...messages].reverse().find((message) => message.role === 'user' &&
    Array.isArray(message.content) && message.content.some((part) =>
      part.type === 'text' && part.text.startsWith(TOOL_RESULT_IMAGES_PREFIX)))
  if (!current || current.role !== 'user' || typeof current.content === 'string') return []
  return current.content.flatMap((part) => {
    if (part.type !== 'text' || !part.text.startsWith(TOOL_RESULT_IMAGES_PREFIX)) return []
    const match = /^Tylina tool result images for ([^\s(]+)/u.exec(part.text)
    return match?.[1] ? [match[1]] : []
  })
}
