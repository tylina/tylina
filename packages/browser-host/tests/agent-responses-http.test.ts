import { expect, test, vi } from 'vitest'
import { createModelHttp } from '@tylina/agent-harness/http'
import type { ChatRequest, ChatMessage } from '@tylina/agent-harness/protocol'
import { stream, chunk } from './fixtures/agent-http'

const connection = { baseUrl: 'https://models.example/v1', apiKey: 'test-key', id: 'test-connection', credentialGeneration: 'ec782af0-16a0-40e9-9ff0-cd21dab132fc', apiProtocol: 'responses' as const }
const request: ChatRequest = { model: 'model-fixture', messages: [{ role: 'system', content: 'System' },
  { role: 'user', content: [{ type: 'text', text: '你好' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }] }],
  tools: [{ type: 'function', function: { name: 'write', description: 'Write', parameters: { type: 'object' } } }],
  reasoning: { effort: 'low' } }
const message = (text: string) => ({ type: 'message', role: 'assistant', id: 'msg-one', status: 'completed',
  content: [{ type: 'output_text', text, annotations: [] }] })
const complete = (output: object[]) => ({ type: 'response.completed', response: { status: 'completed', output,
  usage: { input_tokens: 8, output_tokens: 4, total_tokens: 12 } } })
const call = { type: 'function_call', id: 'fc-one', call_id: 'call-one', name: 'write', arguments: '{"text":"新"}', status: 'completed' }
const reasoning = { type: 'reasoning', id: 'rs-one', summary: [{ type: 'summary_text', text: 'Plan' }], encrypted_content: 'opaque-fixture' }

test('explicit Responses protocol posts to the configured endpoint, streams text and preserves usage', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => stream([
    { type: 'response.created', response: { id: 'r' } },
    { type: 'response.output_text.delta', delta: '你好' }, complete([message('你好')])
  ], false, 1)), onDelta = vi.fn()
  const result = await createModelHttp(fetcher).complete(connection, request, { onDelta })
  expect(result.message.content).toBe('你好')
  expect(result.finishReason).toBe('stop')
  expect(result.usage).toEqual({ input: 8, output: 4, total: 12 })
  expect(onDelta).toHaveBeenCalledExactlyOnceWith({ kind: 'content', text: '你好' })
  expect(String(fetcher.mock.calls[0][0])).toBe('https://models.example/v1/responses')
  const init = fetcher.mock.calls[0][1]!
  expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' })
  expect(JSON.parse(String(init.body))).toEqual({ model: request.model,
    input: [{ role: 'system', content: 'System' }, { role: 'user',
      content: [{ type: 'input_text', text: '你好' }, { type: 'input_image', image_url: 'data:image/png;base64,AA==', detail: 'auto' }] }],
    tools: [{ type: 'function', name: 'write', description: 'Write', parameters: { type: 'object' }, strict: false }],
    reasoning: { effort: 'low' }, stream: true, store: false, include: ['reasoning.encrypted_content'] })
  expect(String(init.body)).not.toContain(connection.apiKey)
})

test('final function calls and opaque reasoning are replayed only to the same account/model/endpoint', async () => {
  const requests: any[] = []
  const http = createModelHttp(async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)))
    return requests.length === 1 ? stream([
      { type: 'response.function_call_arguments.delta', delta: '{"text":' },
      complete([reasoning, call])
    ], false) : stream([complete([message('Done')])], false)
  })
  const first = await http.complete(connection, request)
  expect(first.finishReason).toBe('tool_calls')
  expect(first.message.tool_calls).toEqual([{ id: call.call_id, type: 'function', function: { name: call.name, arguments: call.arguments } }])
  const history: ChatMessage[] = [...request.messages, first.message, { role: 'tool', tool_call_id: call.call_id, content: 'Saved' }]
  await http.complete(connection, { ...request, messages: history })
  expect(requests[1].input.slice(-3)).toEqual([reasoning, call, { type: 'function_call_output', call_id: call.call_id, output: 'Saved' }])
  await http.complete({ ...connection, id: 'another-account' }, { ...request, messages: history })
  expect(JSON.stringify(requests[2])).not.toContain('opaque-fixture')
  expect(requests[2].input.slice(-2)).toEqual([{ type: 'function_call', call_id: call.call_id, name: call.name, arguments: call.arguments },
    { type: 'function_call_output', call_id: call.call_id, output: 'Saved' }])
  const newCredential = { ...connection, apiKey: 'different-project-key', credentialGeneration: 'e8b2f05d-505c-4ee3-a282-e6cea876638d' }
  for (const alternate of [newCredential, { ...connection, credentialGeneration: undefined }]) {
    await http.complete(alternate, { ...request, messages: history })
    const body = JSON.stringify(requests.at(-1))
    for (const opaque of ['opaque-fixture', 'rs-one', 'fc-one', connection.credentialGeneration]) expect(body).not.toContain(opaque)
    expect(requests.at(-1).input.slice(-2)).toEqual(requests[2].input.slice(-2))
  }
  const legacyHistory = history.map((entry) => entry.role === 'assistant' && entry.responses_replay
    ? { ...entry, responses_replay: { ...entry.responses_replay, credentialGeneration: undefined } } : entry)
  await http.complete({ ...connection, credentialGeneration: undefined }, { ...request, messages: legacyHistory })
  expect(JSON.stringify(requests.at(-1))).not.toContain('opaque-fixture')
})

test('the old Chat Completions transport never includes Responses replay data', async () => {
  const result = await createModelHttp(async () => stream([complete([reasoning, call])], false)).complete(connection, request)
  const fetcher = vi.fn<typeof fetch>(async () => stream([chunk({ content: 'Done' }, 'stop')]))
  await createModelHttp(fetcher).complete({ ...connection, apiProtocol: undefined }, { ...request, messages: [result.message] })
  expect(String(fetcher.mock.calls[0][0])).toContain('/chat/completions')
  expect(String(fetcher.mock.calls[0][1]?.body)).not.toContain('opaque-fixture')
  expect(String(fetcher.mock.calls[0][1]?.body)).not.toContain('responses_replay')
})

test.each([
  [{ type: 'response.function_call_arguments.delta', delta: '{' }],
  [{ type: 'response.incomplete', response: { status: 'incomplete', output: [call] } }],
  [{ type: 'response.failed', response: { error: { message: 'secret-gateway-body' } } }],
  [complete([{ ...call, arguments: '[' }])],
  [complete([call, { ...call, id: 'other-item' }])],
  [complete([{ ...reasoning, encrypted_content: null }, call])],
  [{ type: 'response.output_text.delta', delta: 'inconsistent' }, complete([message('other')])],
  [complete([{ type: 'server_tool_unknown', content: 'never execute' }])]
].map((events) => [events] as const))('rejects incomplete, mismatched, or unsafe Responses events before completion', async (events) => {
  const pending = createModelHttp(async () => stream(events, false)).complete(connection, request)
  await expect(pending).rejects.toThrow()
  await expect(pending).rejects.not.toThrow('secret-gateway-body')
})

test('uses encrypted reasoning from the completed output-item event when absent from the final summary and keeps message phase', async () => {
  const result = await createModelHttp(async () => stream([
    { type: 'response.output_item.done', output_index: 0, item: reasoning },
    complete([{ ...reasoning, encrypted_content: null }, { ...message('Working'), phase: 'commentary' }, call])
  ], false)).complete(connection, request)
  expect(result.message.responses_replay?.items[0]).toEqual(reasoning)
  expect(result.message.responses_replay?.items[1]).toMatchObject({ type: 'message', phase: 'commentary' })
  await expect(createModelHttp(async () => stream([
    { type: 'response.output_item.done', output_index: 0, item: reasoning },
    complete([{ ...reasoning, id: 'different' }, call])
  ], false)).complete(connection, request)).rejects.toThrow('inconsistent completed reasoning')
})

test('a new reasoning tool turn without credential identity fails before execution', async () => {
  await expect(createModelHttp(async () => stream([complete([reasoning, call])], false))
    .complete({ ...connection, credentialGeneration: undefined }, request)).rejects.toThrow('Reconnect')
})
