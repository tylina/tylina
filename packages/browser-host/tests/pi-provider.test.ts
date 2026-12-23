import { expect, test, vi } from 'vitest'
import type { AssistantMessage } from '@earendil-works/pi-ai'
import { createBrowserPiProvider } from '@tylina/agent-harness/pi/provider'
import { piRequestMessages, piUserMessage } from '@tylina/agent-harness/pi/messages'
import { createPiEphemeralToolMetadata } from '@tylina/agent-harness/pi/runtime'
import { createModelHttp } from '@tylina/agent-harness/http'
import { chunk, connection, stream } from './fixtures/agent-http'

type Options = Parameters<typeof createBrowserPiProvider>[0]
const model: Options['model'] = { id: 'fixture', name: 'Fixture', provider: 'tylina-fixture', api: 'tylina-browser',
  baseUrl: connection.baseUrl, reasoning: true, input: ['text', 'image'], contextWindow: 10_000, maxTokens: 1000,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
const call = { index: 0, id: 'write-1', type: 'function', function: { name: 'write', arguments: '{"text":"新内容"}' } }

test('Pi keeps completion metadata only for the matching live tool event', () => {
  const bridge = createPiEphemeralToolMetadata()
  const metadata = { 'io.tylina/sourceRevision': 7 }
  bridge.remember('validate-1', {
    content: [{ type: 'text', text: 'Compilation succeeded.' }],
    structuredContent: { valid: true },
    _meta: metadata
  })
  expect(bridge.take('other')).toBeUndefined()
  expect(bridge.take('validate-1')).toEqual(metadata)
  expect(bridge.take('validate-1')).toBeUndefined()
})

function setup(response: () => Response | Promise<Response>) {
  const request = vi.fn<typeof fetch>(async () => response())
  const usage = vi.fn<Options['onUsage']>()
  const imageDelivery = vi.fn<(toolCallIds: string[]) => void>()
  const controller = new AbortController()
  const provider = createBrowserPiProvider({ http: createModelHttp(request), connection, model,
    request: { model: 'fixture', thinking: { type: 'enabled' }, reasoning_effort: 'max' },
    images: true, signal: controller.signal, onUsage: usage,
    onImageDelivery: imageDelivery })
  const run = async () => {
    const output = provider.streamSimple(model, { messages: [piUserMessage('Edit the document')] })
    const events = []
    for await (const event of output) events.push(structuredClone(event))
    return { events, message: await output.result() }
  }
  return { run, request, usage, imageDelivery, controller, provider }
}

test('Pi receives exact reasoning, complete tool identities and reported usage through bounded SSE', async () => {
  const options = setup(() => stream([chunk({ reasoning_content: '先检查。' }), chunk({ tool_calls: [call] }, 'tool_calls'),
    { choices: [], usage: { prompt_tokens: 18, completion_tokens: 7, total_tokens: 25 } }]))
  const result = await options.run()
  expect(result.message.stopReason).toBe('toolUse')
  expect(result.message.content).toEqual([{ type: 'thinking', thinking: '先检查。' },
    { type: 'toolCall', id: 'write-1', name: 'write', arguments: { text: '新内容' } }])
  expect(result.events.filter((event) => event.type === 'toolcall_end')).toHaveLength(1)
  expect(options.usage).toHaveBeenCalledWith({ input: 18, output: 7, total: 25 })
  expect(result.message.usage.totalTokens).toBe(25)
  expect(JSON.parse(String(options.request.mock.calls[0][1]?.body))).toMatchObject({
    model: 'fixture', thinking: { type: 'enabled' }, reasoning_effort: 'max', stream: true
  })
  expect(piRequestMessages({ systemPrompt: 'System', messages: [result.message] }, true)[1]).toMatchObject({
    role: 'assistant', reasoning_content: '先检查。', tool_calls: [{ id: 'write-1', function: { arguments: '{"text":"新内容"}' } }]
  })
})

test('empty reasoning survives Pi checkpoints and content event indexes do not change', async () => {
  const { message, events } = await setup(() => stream([chunk({ reasoning_content: '', content: 'Done' }, 'stop')])).run()
  expect(piRequestMessages({ messages: [message] }, false)).toEqual([{ role: 'assistant', content: 'Done', reasoning_content: '' }])
  expect(events.find((event) => event.type === 'text_end')).toMatchObject({ contentIndex: 0, content: 'Done' })
  expect(message.content[0]).toEqual({ type: 'text', text: 'Done' })
})

test.each([
  ['missing completion marker', () => stream([chunk({ tool_calls: [call] }, 'tool_calls')], false)],
  ['truncated output', () => stream([chunk({ tool_calls: [call] }, 'length')])],
  ['invalid arguments', () => stream([chunk({ tool_calls: [{ ...call, function: { ...call.function, arguments: '{' } }] }, 'tool_calls')])],
  ['non-object arguments', () => stream([chunk({ tool_calls: [{ ...call, function: { ...call.function, arguments: '[]' } }] }, 'tool_calls')])],
  ['HTTP rejection', () => new Response(null, { status: 401 })]
])('%s never publishes an executable Pi tool call', async (_, response) => {
  const options = setup(response)
  const result = await options.run()
  expect(result.message.stopReason).toBe('error')
  expect(result.message.errorMessage).toBeTruthy()
  expect(result.events.filter((event) => event.type.startsWith('toolcall_'))).toEqual([])
  expect(options.usage).toHaveBeenCalledWith(null)
})

test('a cancelled turn does not contact the model and yields a terminal Pi response', async () => {
  const options = setup(() => stream([chunk({ content: 'must not run' }, 'stop')]))
  options.controller.abort()
  expect((await options.run()).message.stopReason).toBe('aborted')
  expect(options.request).not.toHaveBeenCalled()
})

test('batched image receipts follow all tool answers and remain intact when images are disabled', async () => {
  const first = { role: 'toolResult' as const, toolCallId: 'a', toolName: 'render', isError: false, timestamp: 1,
    content: [{ type: 'text' as const, text: 'page' }, { type: 'image' as const, mimeType: 'image/png', data: 'AA==' }] }
  const second = { ...first, toolCallId: 'b' }
  const context = { messages: [first, second] }
  const withImages = piRequestMessages(context, true)
  expect(withImages.map((message) => message.role)).toEqual(['tool', 'tool', 'user'])
  expect(withImages[0]?.content).toContain('Image delivery: included 1 image')
  expect(JSON.stringify(withImages.at(-1))).toContain('data:image/png;base64,AA==')
  const textOnly = piRequestMessages(context, false)
  expect(JSON.stringify(textOnly)).not.toContain('AA==')
  expect(JSON.stringify(textOnly)).toContain('has not seen these images')
  expect(first.content[1]).toHaveProperty('data', 'AA==')
  expect(piRequestMessages({ messages: [piUserMessage([{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }])] }, false))
    .toEqual([{ role: 'user', content: [{ type: 'text', text: expect.stringContaining('not available') }] }])
})

test('only fresh tool visual evidence enters a later Pi model request', () => {
  const previous = { role: 'toolResult' as const, toolCallId: 'previous', toolName: 'tylina', isError: false, timestamp: 1,
    content: [{ type: 'text' as const, text: 'Rendered old page.' },
      { type: 'image' as const, mimeType: 'image/png', data: 'OLD=' }] }
  const response = { role: 'assistant', api: 'tylina-browser', provider: model.provider, model: model.id,
    content: [{ type: 'text' as const, text: 'I inspected the old page.' }], stopReason: 'stop' as const, timestamp: 2,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } satisfies AssistantMessage
  const current = { ...previous, toolCallId: 'current', timestamp: 3,
    content: [{ type: 'text' as const, text: 'Rendered current page.' },
      { type: 'image' as const, mimeType: 'image/png', data: 'CURRENT=' }] }

  const projected = piRequestMessages({ messages: [previous, response, current] }, true)
  expect(JSON.stringify(projected)).not.toContain('OLD=')
  expect(JSON.stringify(projected)).toContain('CURRENT=')
  expect(projected.find((message) => message.role === 'tool' && message.tool_call_id === 'previous')?.content)
    .toContain('from this later request')
  expect(previous.content[1]).toHaveProperty('data', 'OLD=')
})

test('a rendered ImageContent enters the next image-enabled provider request', async () => {
  const options = setup(() => stream([chunk({ content: 'I inspected the rendered page.' }, 'stop')]))
  const rendered = { role: 'toolResult' as const, toolCallId: 'render-1', toolName: 'tylina',
    isError: false, timestamp: 1, content: [
      { type: 'text' as const, text: 'Rendered page 1.' },
      { type: 'image' as const, mimeType: 'image/png', data: 'iVBORw0KGgo=' }
    ] }
  const output = options.provider.streamSimple(model, { messages: [rendered] })
  for await (const _event of output) { /* consume the provider stream */ }
  expect((await output.result()).stopReason).toBe('stop')
  const request = JSON.parse(String(options.request.mock.calls[0][1]?.body))
  const receipt = request.messages.find((message: { role: string }) => message.role === 'tool')
  const attachment = request.messages.find((message: { content: unknown }) => Array.isArray(message.content))
  expect(receipt.content).toContain('Image delivery: included 1 image')
  expect(attachment.content).toEqual([
    { type: 'text', text: expect.stringContaining('render-1') },
    { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' } }
  ])
  expect(options.imageDelivery).toHaveBeenCalledWith(['render-1'])
})

test('a text-only Pi model cannot receive retained images even when the connection allows vision', async () => {
  const options = setup(() => stream([chunk({ content: 'Text-only response' }, 'stop')]))
  const user = piUserMessage([{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }])
  const output = options.provider.streamSimple({ ...model, input: ['text'] }, { messages: [user] })
  for await (const _event of output) { /* consume the real provider stream */ }
  expect((await output.result()).stopReason).toBe('stop')
  const request = JSON.parse(String(options.request.mock.calls[0][1]?.body))
  expect(JSON.stringify(request.messages)).not.toContain('image_url')
  expect(JSON.stringify(request.messages)).toContain('not available')
  expect(user.content).toEqual([{ type: 'image', mimeType: 'image/png', data: 'AA==' }])
})

test('Responses mode replays encrypted reasoning in the actual Pi provider and keeps it separate from display text', async () => {
  const requests: any[] = []
  const reasoning = { type: 'reasoning', id: 'rs-one', summary: [{ type: 'summary_text', text: 'Plan' }], encrypted_content: 'opaque-fixture' }
  const call = { type: 'function_call', id: 'fc-one', call_id: 'call-write', name: 'write', arguments: '{"text":"New"}', status: 'completed' }
  const provider = createBrowserPiProvider({ http: createModelHttp(async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)))
    const output = requests.length === 1 ? [reasoning, call] : [{ type: 'message', id: 'msg-done', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: 'Done', annotations: [] }] }]
    return stream([{ type: 'response.completed', response: { status: 'completed', output } }], false)
  }), connection: { ...connection, id: 'fixture', credentialGeneration: 'ec782af0-16a0-40e9-9ff0-cd21dab132fc', apiProtocol: 'responses' }, model,
    request: { model: model.id }, images: false, signal: new AbortController().signal, onUsage: () => undefined })
  const user = piUserMessage('Edit')
  const first = provider.streamSimple(model, { messages: [user] })
  for await (const _event of first) { /* consume provider */ }
  const completed = await first.result()
  expect(completed.stopReason).toBe('toolUse')
  expect(JSON.stringify(completed.content)).not.toContain('opaque-fixture')
  const restored = JSON.parse(JSON.stringify(completed)) as AssistantMessage
  const second = provider.streamSimple(model, { messages: [user, restored, { role: 'toolResult', toolCallId: call.call_id,
    toolName: call.name, isError: false, timestamp: 1, content: [{ type: 'text', text: 'Saved' }] }] })
  for await (const _event of second) { /* consume provider */ }
  expect((await second.result()).stopReason).toBe('stop')
  expect(requests[1].input.slice(-3)).toEqual([reasoning, call, { type: 'function_call_output', call_id: call.call_id, output: 'Saved' }])
})
