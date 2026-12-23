import { z } from 'zod'
import type { ChatCompletion, ChatDelta, ChatRequest, ChatToolCall } from './protocol'

const boundedText = z.string().max(4 * 1024 * 1024)
const id = z.string().min(1).max(512)
const count = z.number().int().min(0).max(10_000_000_000)
const reasoningSummary = z.object({ type: z.literal('summary_text'), text: boundedText })
const outputText = z.object({ type: z.literal('output_text'), text: boundedText,
  annotations: z.array(z.unknown()).max(1024).optional() })
const refusal = z.object({ type: z.literal('refusal'), refusal: boundedText })
const outputItem = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message'), id: id.optional(), role: z.literal('assistant'),
    status: z.literal('completed').optional(), phase: z.enum(['commentary', 'final_answer']).nullish(), content: z.array(z.discriminatedUnion('type', [outputText, refusal])).max(128) }),
  z.object({ type: z.literal('function_call'), id: id.optional(), call_id: id,
    name: z.string().min(1).max(256), arguments: z.string().min(1).max(512 * 1024),
    status: z.literal('completed').optional() }),
  z.object({ type: z.literal('reasoning'), id: id, status: z.literal('completed').optional(), summary: z.array(reasoningSummary).max(128),
    encrypted_content: z.string().min(1).max(1024 * 1024).nullish() })
])
const replayItem = z.discriminatedUnion('type', [
  z.object({ type: z.literal('message'), id: id.optional(), role: z.literal('assistant'),
    status: z.literal('completed').optional(), phase: z.enum(['commentary', 'final_answer']).nullish(), content: z.array(z.object({
      type: z.literal('output_text'), text: boundedText, annotations: z.tuple([])
    })).max(128) }),
  z.object({ type: z.literal('function_call'), id: id.optional(), call_id: id,
    name: z.string().min(1).max(256), arguments: z.string().min(1).max(512 * 1024),
    status: z.literal('completed').optional() }),
  z.object({ type: z.literal('reasoning'), id: id, status: z.literal('completed').optional(), summary: z.array(reasoningSummary).max(128),
    encrypted_content: z.string().min(1).max(1024 * 1024) })
])
export const responsesReplaySchema = z.object({
  baseUrl: z.string().max(2048), connectionId: id.optional(), credentialGeneration: z.uuid().optional(), model: z.string().min(1).max(256),
  items: z.array(replayItem).max(128)
}).refine((value) => JSON.stringify(value.items).length <= 4 * 1024 * 1024)
export type ResponsesReplay = z.infer<typeof responsesReplaySchema>
type ReplayItem = ResponsesReplay['items'][number]
export interface ResponsesScope { baseUrl: string; connectionId?: string; credentialGeneration?: string; model: string }

/** Keep Responses calls stateless. Never replay opaque provider data to a different endpoint/account/model. */
export function createResponsesRequest(input: ChatRequest, scope: ResponsesScope) {
  const messages: object[] = []
  for (const message of input.messages) {
    if (message.role === 'system') messages.push({ role: 'system', content: message.content })
    else if (message.role === 'user') messages.push({ role: 'user', content: typeof message.content === 'string' ? message.content
      : message.content.map((part) => part.type === 'text' ? { type: 'input_text', text: part.text }
        : { type: 'input_image', image_url: part.image_url.url, detail: 'auto' }) })
    else if (message.role === 'tool') messages.push({ type: 'function_call_output', call_id: message.tool_call_id, output: message.content })
    else {
      const replay = responsesReplaySchema.safeParse(message.responses_replay)
      if (replay.success && scope.connectionId !== undefined && scope.credentialGeneration !== undefined && replay.data.credentialGeneration === scope.credentialGeneration &&
          replay.data.baseUrl === scope.baseUrl && replay.data.connectionId === scope.connectionId &&
          replay.data.model === scope.model) {
        // The replay is tied to the visible durable message and tool identities.
        const text = replay.data.items.flatMap((item) => item.type === 'message' ? item.content.map((part) => part.text) : []).join('')
        const calls = replay.data.items.filter((item) => item.type === 'function_call')
        if (text !== (message.content ?? '') || calls.length !== (message.tool_calls?.length ?? 0) ||
          calls.some((call, index) => {
            const saved = message.tool_calls?.[index]
            if (!saved || saved.id !== call.call_id || saved.function.name !== call.name) return true
            try { return JSON.stringify(JSON.parse(saved.function.arguments)) !== JSON.stringify(JSON.parse(call.arguments)) }
            catch { return true }
          })) throw new Error('The saved Responses context does not match its conversation')
        messages.push(...replay.data.items)
      } else {
        // Plain conversation content is portable; opaque reasoning items are not.
        if (message.content) messages.push({ role: 'assistant', content: message.content })
        for (const call of message.tool_calls ?? []) messages.push({
          type: 'function_call', call_id: call.id, name: call.function.name, arguments: call.function.arguments
        })
      }
    }
  }
  const effort = input.reasoning?.effort ?? input.reasoning_effort
    ?? (input.thinking?.type === 'disabled' || input.reasoning?.enabled === false ? 'none' : undefined)
  return {
    model: input.model, input: messages, stream: true, store: false,
    include: ['reasoning.encrypted_content'],
    ...(input.tools?.length ? { tools: input.tools.map((tool) => ({ type: 'function', ...tool.function, strict: false })) } : {}),
    ...(effort ? { reasoning: { effort } } : {})
  }
}

const completedSchema = z.object({ status: z.literal('completed'), output: z.array(outputItem).max(128),
  usage: z.object({ input_tokens: count, output_tokens: count, total_tokens: count }).nullish() })
const eventType = z.object({ type: z.string().min(1).max(128) })
const deltaSchema = z.object({ delta: boundedText })
const outputDoneSchema = z.object({ output_index: z.number().int().min(0).max(127), item: outputItem })

function invalid(path?: string): Error {
  return new Error('The model returned an invalid Responses streaming event' + (path ? ' (unexpected field shape at ' + path + ')' : '') + '.')
}

/** The terminal response is authoritative; partial tool arguments must never become executable. */
export function createResponsesAccumulator(scope: ResponsesScope, onDelta: (delta: ChatDelta) => void) {
  let streamedText = '', streamedSummary = '', completed: ChatCompletion | null = null
  const finishedReasoning = new Map<number, Extract<z.infer<typeof outputItem>, { type: 'reasoning' }>>()
  const append = (kind: 'content' | 'reasoning', delta: string) => {
    if (streamedText.length + streamedSummary.length + delta.length > 4 * 1024 * 1024)
      throw new Error('The model response exceeds its text limit')
    if (kind === 'content') streamedText += delta
    else streamedSummary += delta
    if (delta) onDelta({ kind, text: delta })
  }
  return {
    push(value: unknown): boolean {
      if (completed) throw invalid()
      const event = eventType.safeParse(value)
      if (!event.success) throw invalid('type')
      const kind = event.data.type
      if (kind === 'error' || kind === 'response.failed') throw new Error('The Responses API failed to complete the model request')
      if (kind === 'response.incomplete') {
        const reason = z.object({ response: z.object({ incomplete_details: z.object({
          reason: z.enum(['max_output_tokens', 'content_filter'])
        }).nullish() }) }).safeParse(value)
        if (reason.success && reason.data.response.incomplete_details?.reason === 'max_output_tokens')
          throw new Error('The model reached its output limit before completing the turn')
        if (reason.success && reason.data.response.incomplete_details?.reason === 'content_filter')
          throw new Error('The model declined this response')
        throw new Error('The model interrupted its Responses output before completion; try again')
      }
      if (kind === 'response.output_text.delta' || kind === 'response.reasoning_summary_text.delta') {
        const parsed = deltaSchema.safeParse(value)
        if (!parsed.success) throw invalid('delta')
        append(kind === 'response.output_text.delta' ? 'content' : 'reasoning', parsed.data.delta)
        return false
      }
      if (kind === 'response.output_item.done') {
        const item = outputDoneSchema.safeParse(value)
        if (!item.success) throw invalid('output_item')
        const { item: done, output_index: index } = item.data
        if (done.type === 'reasoning') {
          if (finishedReasoning.has(index)) throw new Error('The model repeated a completed reasoning item')
          finishedReasoning.set(index, done)
        }
        return false
      }
      if (kind !== 'response.completed') return false
      const parsed = completedSchema.safeParse((value as { response?: unknown }).response)
      if (!parsed.success) throw invalid('response.' + parsed.error.issues[0]?.path.join('.'))
      const { output, usage } = parsed.data
      const replay: ReplayItem[] = [], calls: ChatToolCall[] = []
      let text = '', reasoning = '', size = 0, reasoningUnavailable = false
      const ids = new Set<string>(), callIds = new Set<string>()
      const account = (value: string) => {
        size += value.length
        if (size > 4 * 1024 * 1024) throw new Error('The model response exceeds its text limit')
      }
      for (const [index, item] of output.entries()) {
        const doneReasoning = finishedReasoning.get(index)
        if (doneReasoning && (item.type !== 'reasoning' || item.id !== doneReasoning.id ||
          JSON.stringify(item.summary) !== JSON.stringify(doneReasoning.summary) ||
          (item.encrypted_content && doneReasoning.encrypted_content && item.encrypted_content !== doneReasoning.encrypted_content))) {
          throw new Error('The model returned inconsistent completed reasoning items')
        }
        if (item.id) {
          if (ids.has(item.id)) throw new Error('The model reused a Responses item identifier')
          ids.add(item.id)
        }
        if (item.type === 'message') {
          const content: Extract<ReplayItem, { type: 'message' }>['content'] = []
          for (const part of item.content) {
            if (part.type === 'refusal') throw new Error('The model declined this response')
            text += part.text; account(part.text)
            // Only locally supported text is replayed; never propagate arbitrary annotation payloads.
            content.push({ type: 'output_text', text: part.text, annotations: [] })
          }
          replay.push({ ...item, content })
        } else if (item.type === 'function_call') {
          if (callIds.has(item.call_id) || calls.length >= 64) throw new Error('The model returned ambiguous or excessive tool calls')
          callIds.add(item.call_id)
          try {
            const args: unknown = JSON.parse(item.arguments)
            if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error()
          } catch { throw new Error('The model returned invalid tool arguments') }
          account(item.name); account(item.arguments)
          calls.push({ id: item.call_id, type: 'function', function: { name: item.name, arguments: item.arguments } })
          replay.push(item)
        } else {
          for (const part of item.summary) { reasoning += part.text; account(part.text) }
          // A stateless reasoning tool turn must carry the encrypted item back
          // to the same API, not just the human-readable summary.
          const encrypted = item.encrypted_content ?? doneReasoning?.encrypted_content
          if (!encrypted) reasoningUnavailable = true
          else { account(encrypted); replay.push({ ...item, encrypted_content: encrypted }) }
        }
      }
      if ([...finishedReasoning.keys()].some((index) => index >= output.length))
        throw new Error('The completed response omitted a reasoning item')
      if (reasoningUnavailable && calls.length) throw new Error('The Responses endpoint did not return encrypted reasoning needed to continue this tool call')
      if (calls.length && replay.some((item) => item.type === 'reasoning') && (!scope.connectionId || !scope.credentialGeneration))
        throw new Error('Reconnect the model API before continuing this reasoning tool call')
      if (!text.startsWith(streamedText) || !reasoning.startsWith(streamedSummary))
        throw new Error('The model returned inconsistent streaming and completed Responses content')
      const validatedReplay = responsesReplaySchema.safeParse({ ...scope, items: replay })
      if (!validatedReplay.success) throw new Error('The saved Responses context exceeds its limit')
      append('content', text.slice(streamedText.length)); append('reasoning', reasoning.slice(streamedSummary.length))
      completed = { message: { role: 'assistant', content: text || null,
        ...(reasoning ? { reasoning_content: reasoning } : {}),
        ...(calls.length ? { tool_calls: calls } : {}), responses_replay: validatedReplay.data },
        finishReason: calls.length ? 'tool_calls' : 'stop',
        usage: usage ? { input: usage.input_tokens, output: usage.output_tokens, total: usage.total_tokens } : null }
      return true
    },
    finish(): ChatCompletion {
      if (!completed) throw new Error('The model connection ended before the Responses document completed')
      return completed
    }
  }
}
