import { createParser } from 'eventsource-parser'
import { modelInfo, type ModelInfo } from './model-capabilities'
import { createChatAccumulator, type ChatRequest, type ChatDelta } from './protocol'
import { createResponsesAccumulator, createResponsesRequest } from './responses-protocol'

export interface ModelConnection { baseUrl: string; apiKey: string; id?: string; credentialGeneration?: string; apiProtocol?: 'chat-completions' | 'responses' }
export function normalizeModelBaseUrl(value: string): string {
  const url = new URL(value)
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) ||
    url.username || url.password || url.search || url.hash) throw new Error('Enter an HTTPS API base URL without credentials, query or fragment')
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  return url.href
}
function headers(connection: ModelConnection) {
  const key = connection.apiKey.trim()
  if (!key || key.length > 8192 || key.includes('\r') || key.includes('\n')) throw new Error('Enter a valid API key')
  return { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
}
const statusMessage = (status: number) => status === 401 || status === 403 ? 'The model API rejected this key or its permissions' :
  status === 402 ? 'The model account has insufficient balance' : status === 429 ? 'The model API is rate limited; try again later' :
  `The model API request failed (HTTP ${status})`

export class ModelHttpError extends Error {
  constructor(readonly status: number) { super(statusMessage(status)); this.name = 'ModelHttpError' }
}

export function createModelHttp(request: typeof fetch = (...args) => fetch(...args)) {
  const catalog = async (connection: ModelConnection, signal?: AbortSignal): Promise<ModelInfo[]> => {
      const operation = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(30_000)])
      const response = await request(new URL('models', normalizeModelBaseUrl(connection.baseUrl)), {
        headers: headers(connection), credentials: 'omit', redirect: 'error', cache: 'no-store', signal: operation })
      if (!response.ok) { await response.body?.cancel(); throw new ModelHttpError(response.status) }
      const chunks: Uint8Array[] = [], reader = response.body?.getReader()
      if (!reader) throw new Error('The model API returned an empty model list')
      const abort = () => { void reader.cancel().catch(() => undefined) }
      operation.addEventListener('abort', abort, { once: true })
      let size = 0
      try {
        while (true) {
          operation.throwIfAborted()
          const part = await reader.read(); operation.throwIfAborted()
          if (part.done) break
          size += part.value.length
          if (size > 1024 * 1024) throw new Error('The model list exceeds 1 MiB')
          chunks.push(part.value)
        }
        const bytes = new Uint8Array(size); let offset = 0
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
        const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
        if (!Array.isArray(value?.data) || value.data.length > 1000 || value.data.some((item: { id?: unknown } | null) =>
          typeof item?.id !== 'string' || !item.id || item.id.length > 256)) throw new Error('The model API returned an invalid model list')
        return [...new Map<string, ModelInfo>(value.data.map((item: Parameters<typeof modelInfo>[0]) => [item.id, modelInfo(item)])).values()]
      } finally { operation.removeEventListener('abort', abort); await reader.cancel().catch(() => undefined); reader.releaseLock() }
  }
  return {
    catalog,
    async models(connection: ModelConnection, signal?: AbortSignal): Promise<string[]> {
      return (await catalog(connection, signal)).map((model) => model.id)
    },
    async complete(connection: ModelConnection, input: ChatRequest, options: {
      signal?: AbortSignal; onDelta?(delta: ChatDelta): void; idleTimeoutMs?: number
    } = {}) {
      const scope = new AbortController(), signal = AbortSignal.any([
        scope.signal, AbortSignal.timeout(15 * 60_000), ...(options.signal ? [options.signal] : [])])
      const responses = connection.apiProtocol === 'responses'
      const baseUrl = normalizeModelBaseUrl(connection.baseUrl)
      const responseScope = { baseUrl, connectionId: connection.id, credentialGeneration: connection.credentialGeneration, model: input.model }
      const body = JSON.stringify(responses ? createResponsesRequest(input, responseScope) : { ...input,
        messages: input.messages.map((message) => {
          if (message.role !== 'assistant' || !message.responses_replay) return message
          const { responses_replay: _replay, reasoning_content: _summary, ...portable } = message
          return portable
        }), stream: true, stream_options: { include_usage: true } })
      if (new TextEncoder().encode(body).length > 32 * 1024 * 1024) throw new Error('The model request exceeds 32 MiB; start a new conversation')
      const response = await request(new URL(responses ? 'responses' : 'chat/completions', baseUrl), {
        method: 'POST', headers: headers(connection), body, credentials: 'omit', redirect: 'error', cache: 'no-store', signal })
      if (!response.ok) { await response.body?.cancel(); throw new ModelHttpError(response.status) }
      if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'text/event-stream' || !response.body) {
        await response.body?.cancel(); throw new Error('The model API did not return a streaming response')
      }
      const onDelta = options.onDelta ?? (() => undefined)
      const accumulator = responses ? createResponsesAccumulator(responseScope, onDelta) : (() => {
        const chat = createChatAccumulator(onDelta)
        return { finish: chat.finish, push(value: unknown) { chat.push(value); return false } }
      })()
      let done = false, size = 0
      const parser = createParser({ maxBufferSize: (responses ? 8 : 1) * 1024 * 1024,
        onError(error) { if (error.type === 'max-buffer-size-exceeded') throw new Error('The model stream contains an oversized event') },
        onEvent(event) {
          if (done) return
          if (event.data.trim() === '[DONE]') { done = true; return }
          let value: unknown
          try { value = JSON.parse(event.data) } catch { throw new Error('The model stream contains invalid JSON') }
          if (accumulator.push(value) === true) done = true
        }
      })
      const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
      const abort = () => { void reader.cancel().catch(() => undefined) }
      signal.addEventListener('abort', abort, { once: true })
      let idle: ReturnType<typeof setTimeout> | undefined
      try {
        while (!done) {
          signal.throwIfAborted()
          idle = setTimeout(() => scope.abort(new Error('The model stopped responding; try again')), options.idleTimeoutMs ?? 120_000)
          const part = await reader.read(); clearTimeout(idle); signal.throwIfAborted()
          if (part.done) { parser.feed(decoder.decode()); break }
          size += part.value.length
          if (size > 32 * 1024 * 1024) throw new Error('The model stream exceeds 32 MiB')
          parser.feed(decoder.decode(part.value, { stream: true }))
        }
        if (!done) throw new Error('The model connection ended before the response completed')
        return accumulator.finish()
      } finally { clearTimeout(idle); signal.removeEventListener('abort', abort); await reader.cancel().catch(() => undefined); reader.releaseLock() }
    }
  }
}
