import { expect, test, vi } from 'vitest'
import { createModelHttp, normalizeModelBaseUrl } from '@tylina/agent-harness/http'
import type { ChatRequest } from '@tylina/agent-harness/protocol'

import { chunk, connection, stream } from './fixtures/agent-http'
const input: ChatRequest = { model: 'discovered-model-id', messages: [{ role: 'user', content: '你好' }] }

test('streaming assembles fragmented UTF-8, reasoning and tool arguments while retaining exact protocol messages', async () => {
  const deltas: unknown[] = [], requests: { url: string; init?: RequestInit }[] = []
  const http = createModelHttp(async (url, init) => {
    requests.push({ url: String(url), init })
    return stream([chunk({ reasoning_content: '检查' }), chunk({ content: '我来处理。' }),
      chunk({ tool_calls: [{ index: 0, id: 'call-1', type: 'function', function: { name: 'write_file', arguments: '{"text":"中' } }] }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: '文"}' } }] }),
      { ...chunk({}, 'tool_calls'), usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } }
    ], true, 1)
  })
  const result = await http.complete(connection, input, { onDelta: (delta) => deltas.push(delta) })
  expect(result).toEqual({ message: { role: 'assistant', content: '我来处理。', reasoning_content: '检查',
    tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'write_file', arguments: '{"text":"中文"}' } }] },
    finishReason: 'tool_calls', usage: { input: 12, output: 8, total: 20 } })
  expect(deltas.length).toBe(4)
  expect(requests[0].url).toBe('https://api.deepseek.com/v1/chat/completions')
  expect(requests[0].init).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' })
  expect(JSON.parse(String(requests[0].init?.body))).toMatchObject({ ...input, stream: true, stream_options: { include_usage: true } })
  expect(requests[0].init?.body).not.toContain(connection.apiKey)
})

test('incomplete streams and ambiguous tool identifiers never become completed responses', async () => {
  for (const response of [
    stream([chunk({ content: 'Partial' })]),
    stream([chunk({}, 'stop')], false),
    stream([chunk({ tool_calls: [{ index: 1, id: 'one', function: { name: 'read', arguments: '{}' } }] }, 'tool_calls')]),
    stream([chunk({ tool_calls: [{ index: 0, id: 'one', function: { name: 'read', arguments: '{}' } }] }), chunk({ tool_calls: [{ index: 0, id: 'two' }] }, 'tool_calls')])
  ]) await expect(createModelHttp(async () => response).complete(connection, input)).rejects.toThrow()
  const complete = await createModelHttp(async () => stream([chunk({ reasoning_content: '' }, 'stop')])).complete(connection, input)
  expect(complete.message).toHaveProperty('reasoning_content', '')
})

test('malformed stream diagnostics identify the schema field without leaking upstream values', async () => {
  const privateValue = 'synthetic confidential gateway payload'
  for (const [event, diagnostic] of [
    [chunk({ content: { privateValue } }), 'unexpected field shape at choices.0.delta.content'],
    [{ type: 'response.failed', error: { message: privateValue } }, 'unexpected field shape at choices']
  ] as const) {
    const http = createModelHttp(async () => stream([event]))
    const onDelta = vi.fn()
    const pending = http.complete(connection, input, { onDelta })
    await expect(pending).rejects.toThrow(diagnostic)
    await expect(pending).rejects.toThrow('supports Chat Completions streaming')
    await expect(pending).rejects.not.toThrow(privateValue)
    expect(onDelta).not.toHaveBeenCalled()
  }
})

test('caller cancellation and idle expiry close a stalled body without waiting for the provider', async () => {
  for (const idle of [false, true]) {
    const cancelled = vi.fn(), abort = new AbortController()
    const http = createModelHttp(async () => new Response(new ReadableStream({ cancel: cancelled }), { headers: { 'Content-Type': 'text/event-stream' } }))
    const pending = http.complete(connection, input, { signal: abort.signal, idleTimeoutMs: idle ? 10 : 1000 })
    const asserted = expect(pending).rejects.toThrow()
    if (!idle) abort.abort(new Error('Stopped by the user'))
    await asserted
    expect(cancelled).toHaveBeenCalledOnce()
  }
})

test('model discovery validates the actual list and exposes status errors without reflecting provider bodies or keys', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ data: [{ id: 'model-b' }, { id: 'model-a' }, { id: 'model-b' }] }))
  expect(await createModelHttp(fetcher).models(connection)).toEqual(['model-b', 'model-a'])
  expect(String(fetcher.mock.calls[0]?.[0])).toBe('https://api.deepseek.com/v1/models')
  const forbidden = createModelHttp(async () => new Response(connection.apiKey, { status: 401 }))
  await expect(forbidden.complete(connection, input)).rejects.toThrow('rejected this key')
  await expect(forbidden.models(connection)).rejects.not.toThrow(connection.apiKey)
  for (const base of ['https://key@api.test', 'https://api.test/?key=secret', 'https://api.test/#key', 'http://api.test', 'file:///api']) {
    expect(() => normalizeModelBaseUrl(base)).toThrow()
  }
  expect(normalizeModelBaseUrl('http://127.0.0.1:1234/v1')).toBe('http://127.0.0.1:1234/v1/')
})


test('model discovery preserves declared capabilities without classifying model names', async () => {
  const http = createModelHttp(async () => Response.json({ data: [
    { id: 'new-alias', context_length: 131072, supported_parameters: ['reasoning'], reasoning: { supported_efforts: ['economy', 'extended'] }, architecture: { input_modalities: ['text', 'image'] } },
    { id: 'deepseek-v4-pro', supported_parameters: [], architecture: { input_modalities: ['text'] } },
    { id: 'unknown', supported_parameters: 'invalid', reasoning_efforts: [4] }
  ] }))
  expect(await http.catalog(connection)).toEqual([
    { id: 'new-alias', parameters: ['reasoning'], efforts: ['economy', 'extended'], images: true, contextWindow: 131072 },
    { id: 'deepseek-v4-pro', parameters: [], images: false }, { id: 'unknown' }
  ])
})
