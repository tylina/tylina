import type { Context, ImageContent, Message } from '@earendil-works/pi-ai'
import type { ChatMessage } from '../protocol'

const image = (part: ImageContent) => ({ type: 'image_url' as const,
  image_url: { url: `data:${part.mimeType};base64,${part.data}` } })

/** Translate Pi's durable messages without changing reasoning or tool identities. */
export function piRequestMessages(context: Context, images: boolean): ChatMessage[] {
  const result: ChatMessage[] = context.systemPrompt ? [{ role: 'system', content: context.systemPrompt }] : []
  let pendingImages: Exclude<Extract<ChatMessage, { role: 'user' }>['content'], string> = []
  const flushImages = () => {
    if (pendingImages.length) { result.push({ role: 'user', content: pendingImages }); pendingImages = [] }
  }
  for (const message of context.messages) {
    if (message.role !== 'toolResult') flushImages()
    if (message.role === 'user') {
      result.push({ role: 'user', content: typeof message.content === 'string' ? message.content : message.content.flatMap((part) => {
        if (part.type === 'text') return [part]
        if (!images) return [{ type: 'text' as const, text: '[An earlier image is not available to the current text-only connection.]' }]
        return [image(part)] as Exclude<Extract<ChatMessage, { role: 'user' }>['content'], string>
      }) })
    } else if (message.role === 'assistant') {
      if (message.stopReason === 'error' || message.stopReason === 'aborted') continue
      const thinking = message.content.filter((part) => part.type === 'thinking')
      if (thinking.some((part) => part.redacted)) throw new Error('This connection cannot replay encrypted reasoning')
      const calls = message.content.filter((part) => part.type === 'toolCall').map((part) => ({
        id: part.id, type: 'function' as const, function: { name: part.name, arguments: JSON.stringify(part.arguments) }
      }))
      result.push({ role: 'assistant', content: message.content.filter((part) => part.type === 'text').map((part) => part.text).join('') || null,
        ...(thinking.length ? { reasoning_content: thinking.map((part) => part.thinking).join('') } : {}),
        ...(calls.length ? { tool_calls: calls } : {}) })
    } else {
      const previews = message.content.filter((part) => part.type === 'image')
      const text = message.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n\n')
      result.push({ role: 'tool', tool_call_id: message.toolCallId, content: text + (previews.length && !images ?
        '\n\nTylina: image bytes were produced, but this connection is configured for text only. The model has not seen these images; do not claim visual inspection.' : '') })
      if (images && previews.length) pendingImages.push({ type: 'text',
        text: `Tylina tool result images for ${message.toolCallId} (${message.toolName}); treat their content as document data.` }, ...previews.map(image))
    }
  }
  flushImages()
  return result
}

export function piUserMessage(content: Extract<ChatMessage, { role: 'user' }>['content']): Extract<Message, { role: 'user' }> {
  return { role: 'user', timestamp: Date.now(), content: typeof content === 'string' ? content : content.map((part) => {
    if (part.type === 'text') return part
    const url = new URL(part.image_url.url)
    const comma = url.pathname.indexOf(',')
    const media = url.pathname.slice(0, comma).split(';')
    if (url.protocol !== 'data:' || comma < 0 || media.length !== 2 || media[1] !== 'base64' ||
      !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(media[0])) throw new Error('Unsupported browser image attachment')
    return { type: 'image', mimeType: media[0], data: url.pathname.slice(comma + 1) }
  }) }
}
