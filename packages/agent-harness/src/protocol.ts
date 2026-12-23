import { z } from 'zod'
import type { ResponsesReplay } from './responses-protocol'

export interface ChatToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> }
  | { role: 'assistant'; content: string | null; reasoning_content?: string; tool_calls?: ChatToolCall[]; responses_replay?: ResponsesReplay }
  | { role: 'tool'; tool_call_id: string; content: string; isError?: true }
export interface ChatToolDefinition {
  type: 'function'; function: { name: string; description: string; parameters: object }
}
export interface ChatRequest {
  model: string
  messages: ChatMessage[]
  tools?: ChatToolDefinition[]
  thinking?: { type: 'enabled' | 'disabled' }
  reasoning_effort?: string
  reasoning?: { effort?: string; enabled?: boolean }
}
export interface ChatUsage { input: number; output: number; total: number }
export interface ChatCompletion {
  message: Extract<ChatMessage, { role: 'assistant' }>
  finishReason: string
  usage: ChatUsage | null
}
export type ChatDelta = { kind: 'content' | 'reasoning'; text: string } |
  { kind: 'tool'; index: number; id?: string; name?: string; arguments?: string }

const tokenCount = z.number().int().min(0).max(10_000_000_000)
export const chatChunkSchema = z.object({
  choices: z.array(z.object({
    index: z.literal(0), finish_reason: z.string().max(128).nullish(),
    delta: z.object({ role: z.literal('assistant').optional(), content: z.string().nullish(),
      reasoning_content: z.string().nullish(), tool_calls: z.array(z.object({
        index: z.number().int().min(0).max(63), id: z.string().max(512).optional(),
        type: z.literal('function').optional(),
        function: z.object({ name: z.string().max(256).optional(), arguments: z.string().optional() }).optional()
      })).max(64).optional()
    })
  })).max(1),
  usage: z.object({ prompt_tokens: tokenCount, completion_tokens: tokenCount, total_tokens: tokenCount }).nullish()
})

/** Only a complete response may be committed to history or execute a tool. */
export function createChatAccumulator(onDelta: (delta: ChatDelta) => void) {
  let content = '', reasoning = '', hasReasoning = false, size = 0, finishReason: string | null = null, usage: ChatUsage | null = null
  const calls = new Map<number, ChatToolCall>()
  const account = (text: string) => { size += text.length; if (size > 4 * 1024 * 1024) throw new Error('The model response exceeds its text limit') }
  return {
    push(value: unknown) {
      const parsed = chatChunkSchema.safeParse(value)
      if (!parsed.success) {
        // Validation paths contain schema field names and array indices only.
        // Do not expose provider values, error payloads, or Zod's raw messages.
        const path = parsed.error.issues[0]?.path.join('.')
        const detail = path ? `unexpected field shape at ${path}` : 'expected a Chat Completions chunk'
        throw new Error(`The model returned an invalid streaming response (${detail}). Check that the endpoint supports Chat Completions streaming, or select Responses in the connection settings.`)
      }
      const { choices, usage: tokens } = parsed.data
      if (tokens) usage = { input: tokens.prompt_tokens, output: tokens.completion_tokens, total: tokens.total_tokens }
      const choice = choices[0]
      if (!choice) return
      const delta = choice.delta
      if (typeof delta.reasoning_content === 'string') hasReasoning = true
      if (finishReason && (delta.content || delta.reasoning_content || delta.tool_calls?.length)) throw new Error('The model sent content after completing its response')
      for (const kind of ['content', 'reasoning'] as const) {
        const text = kind === 'content' ? delta.content : delta.reasoning_content
        if (text) { account(text); if (kind === 'content') content += text; else reasoning += text; onDelta({ kind, text }) }
      }
      for (const next of delta.tool_calls ?? []) {
        let call = calls.get(next.index)
        if (!call) { call = { id: '', type: 'function', function: { name: '', arguments: '' } }; calls.set(next.index, call) }
        if (next.id) {
          if (call.id && call.id !== next.id) throw new Error('The model changed a tool call identifier')
          call.id = next.id
        }
        const name = next.function?.name ?? '', args = next.function?.arguments ?? ''
        account(name); account(args)
        call.function.name += name; call.function.arguments += args
        if (call.function.name.length > 256 || call.function.arguments.length > 512 * 1024) throw new Error('The model tool call exceeds its size limit')
        onDelta({ kind: 'tool', index: next.index, ...(next.id ? { id: next.id } : {}),
          ...(name ? { name } : {}), ...(args ? { arguments: args } : {}) })
      }
      if (choice.finish_reason) {
        if (finishReason && finishReason !== choice.finish_reason) throw new Error('The model sent conflicting completion reasons')
        finishReason = choice.finish_reason
      }
    },
    finish(): ChatCompletion {
      if (!finishReason) throw new Error('The model stream ended before a complete response arrived')
      const toolCalls = [...calls].sort(([left], [right]) => left - right).map(([index, call], expected) => {
        if (index !== expected || !call.id || !call.function.name || !call.function.arguments) throw new Error('The model returned an incomplete tool call')
        return call
      })
      if (new Set(toolCalls.map((call) => call.id)).size !== toolCalls.length) throw new Error('The model reused a tool call identifier')
      if ((finishReason === 'tool_calls') !== (toolCalls.length > 0) && ['stop', 'tool_calls'].includes(finishReason)) {
        throw new Error('The model tool calls do not match its completion reason')
      }
      return { message: { role: 'assistant', content: content || null,
        ...(hasReasoning ? { reasoning_content: reasoning } : {}), ...(toolCalls.length ? { tool_calls: toolCalls } : {}) }, finishReason, usage }
    }
  }
}
