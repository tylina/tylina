import type { LanguageModel, ModelMessage } from 'ai'
import type { ChatMessage } from '@tylina/agent-harness/protocol'
import { responsesReplaySchema } from '@tylina/agent-harness/responses-protocol'
import { TOOL_RESULT_IMAGES_PREFIX } from '@tylina/agent-harness/tool-result-content'

export type BrowserSdkModel = Extract<LanguageModel, { specificationVersion: 'v4' }>
type ProviderPrompt = Parameters<BrowserSdkModel['doStream']>[0]['prompt']

export function toSdkToolOutput(value: string, isError?: boolean) {
  return isError ? { type: 'error-text' as const, value } : { type: 'text' as const, value }
}

/** Stored conversations remain portable data; the SDK projection is recreated for each request. */
export function toSdkMessages(messages: ChatMessage[], images: boolean): ModelMessage[] {
  const names = new Map<string, string>()
  const evidence = new Set<number>()
  let latestConversationBoundary = -1
  for (const [index, message] of messages.entries()) {
    if (isToolVisualEvidence(messages, index)) evidence.add(index)
    else if (message.role === 'assistant' || message.role === 'user') latestConversationBoundary = index
  }
  return messages.flatMap((message, index): ModelMessage[] => {
    if (message.role === 'system') return [message]
    if (message.role === 'user') {
      if (evidence.has(index) && index <= latestConversationBoundary) return []
      if (typeof message.content === 'string') return [{ role: 'user', content: message.content }]
      if (!images && message.content.some((part) => part.type === 'image_url')) return [{ role: 'user',
        content: message.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n\n') +
          '\n\nTylina: the earlier images are not available to the current text-only connection. Do not claim to have seen them.' }]
      return [{ role: 'user', content: message.content.map((part) => {
        if (part.type === 'text') return part
        const url = new URL(part.image_url.url)
        return { type: 'file' as const, data: url, mediaType: imageMediaType(url) }
      }) }]
    }
    if (message.role === 'assistant') {
      for (const call of message.tool_calls ?? []) names.set(call.id, call.function.name)
      return [{ role: 'assistant',
        ...(message.responses_replay ? { providerOptions: { 'tylina-browser': { responsesReplay: message.responses_replay } } } : {}),
        content: [
        ...(message.reasoning_content !== undefined ? [{ type: 'reasoning' as const, text: message.reasoning_content }] : []),
        ...(message.content ? [{ type: 'text' as const, text: message.content }] : []),
        ...(message.tool_calls ?? []).map((call) => ({ type: 'tool-call' as const, toolCallId: call.id, toolName: call.function.name,
          // The original argument text remains in stored history, including a rejected malformed call.
          input: parseSavedArguments(call.function.arguments) }))
      ] }]
    }
    const toolName = names.get(message.tool_call_id)
    if (!toolName) throw new Error('The saved conversation contains an unmatched tool result')
    return [{ role: 'tool', content: [{ type: 'tool-result', toolCallId: message.tool_call_id, toolName,
      output: toSdkToolOutput(message.content, message.isError) }] }]
  })
}

function isToolVisualEvidence(messages: ChatMessage[], index: number): boolean {
  const message = messages[index], previous = messages[index - 1]
  return message?.role === 'user' && Array.isArray(message.content) && previous?.role === 'tool' &&
    message.content.some((part) => part.type === 'image_url') &&
    message.content.some((part) => part.type === 'text' && part.text.startsWith(TOOL_RESULT_IMAGES_PREFIX))
}

export function fromSdkPrompt(prompt: ProviderPrompt): ChatMessage[] {
  return prompt.flatMap((message): ChatMessage[] => {
    if (message.role === 'system') return [{ role: 'system', content: message.content }]
    if (message.role === 'user') return [{ role: 'user', content: message.content.map((part) => {
      if (part.type === 'text') return { type: 'text', text: part.text }
      if (!part.mediaType.startsWith('image/')) throw new Error('This model connection accepts text and document images')
      if (part.data.type === 'url') return { type: 'image_url', image_url: { url: part.data.url.href } }
      if (part.data.type !== 'data') throw new Error('The image must contain actual bytes or a URL')
      const base64 = typeof part.data.data === 'string' ? part.data.data : encodeBase64(part.data.data)
      return { type: 'image_url', image_url: { url: `data:${part.mediaType};base64,${base64}` } }
    }) }]
    if (message.role === 'tool') return message.content.map((part) => {
      if (part.type !== 'tool-result') throw new Error('This connection does not accept tool approval messages')
      const output = part.output
      if (output.type !== 'text' && output.type !== 'error-text') throw new Error('The document tool must provide a textual receipt')
      return { role: 'tool', tool_call_id: part.toolCallId, content: output.value }
    })
    const text = message.content.filter((part) => part.type === 'text').map((part) => part.text).join('')
    const reasoning = message.content.filter((part) => part.type === 'reasoning')
    const calls = message.content.filter((part) => part.type === 'tool-call').map((part) => ({
      id: part.toolCallId, type: 'function' as const, function: { name: part.toolName, arguments: JSON.stringify(part.input) }
    }))
    const replay = responsesReplaySchema.safeParse(message.providerOptions?.['tylina-browser']?.responsesReplay)
    return [{ role: 'assistant', content: text || null,
      ...(reasoning.length ? { reasoning_content: reasoning.map((part) => part.text).join('') } : {}),
      ...(calls.length ? { tool_calls: calls } : {}), ...(replay.success ? { responses_replay: replay.data } : {}) }]
  })
}

function parseSavedArguments(value: string): unknown {
  try { return JSON.parse(value) } catch { return value }
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  return btoa(binary)
}

/** AI SDK v6+ uses FilePart for images; keep the MIME type explicit for providers. */
function imageMediaType(url: URL): string {
  if (url.protocol === 'data:') {
    const header = url.pathname.split(',', 1)[0] ?? ''
    const mediaType = header.slice(0, header.indexOf(';'))
    if (mediaType.startsWith('image/')) return mediaType
  }
  return 'image/*'
}
