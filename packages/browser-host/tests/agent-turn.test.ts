import { expect, test, vi } from 'vitest'
import { z } from 'zod'
import { ToolRegistry } from '@tylina/agent-tools/registry'
import { createModelHttp } from '@tylina/agent-harness/http'
import { runAgentTurn, type AgentTurnEvent } from '../src/agent/turn'
import type { ChatMessage } from '@tylina/agent-harness/protocol'
import { chunk, connection, stream } from './fixtures/agent-http'

const annotations = { title: 'Write', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
const call = (index = 0) => ({ index, id: `call-${index}`, type: 'function', function: { name: 'write', arguments: '{"text":"New"}' } })
function setup() {
  const tools = new ToolRegistry(), write = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'Saved' }] }))
  tools.registerTool('write', { description: 'Write exact text', inputSchema: z.object({ text: z.string() }), annotations }, write)
  const messages: ChatMessage[] = [{ role: 'user', content: 'Edit the document' }]
  const emit = vi.fn<(event: AgentTurnEvent) => void>(), checkpoint = vi.fn(async () => undefined), verifyCompletion = vi.fn(async () => null)
  return { tools, write, messages, emit, checkpoint, verifyCompletion, connection,
    signal: new AbortController().signal, images: false, request: { model: 'selected-model' } }
}

test('a failed model request retains completed tool results and reasoning for continuation without replaying the mutation', async () => {
  const options = setup(), requests: ChatMessage[][] = []
  const http = createModelHttp(async (_, init) => {
    requests.push(JSON.parse(String(init?.body)).messages)
    if (requests.length === 1) return stream([chunk({ reasoning_content: 'Plan', tool_calls: [call()] }, 'tool_calls')])
    if (requests.length === 2) return new Response(null, { status: 503 })
    return stream([chunk({ content: 'Done' }, 'stop')])
  })
  await expect(runAgentTurn({ ...options, http })).rejects.toThrow('503')
  expect(options.write).toHaveBeenCalledOnce()
  expect(options.messages[1]).toMatchObject({ role: 'assistant', reasoning_content: 'Plan', tool_calls: [{ id: 'call-0' }] })
  expect(options.messages[2]).toEqual({ role: 'tool', tool_call_id: 'call-0', content: 'Saved' })
  await runAgentTurn({ ...options, http })
  expect(options.write).toHaveBeenCalledOnce()
  expect(requests[2][1]).toHaveProperty('reasoning_content', 'Plan')
})

test('cancelling a tool batch records the completed mutation and cancellation replies for unstarted calls', async () => {
  const options = setup(), controller = new AbortController()
  options.write.mockImplementationOnce(async () => { controller.abort(); return { content: [{ type: 'text', text: 'Saved' }] } })
  const http = createModelHttp(async () => stream([chunk({ tool_calls: [call(0), call(1)] }, 'tool_calls')]))
  await expect(runAgentTurn({ ...options, signal: controller.signal, http })).rejects.toThrow()
  expect(options.write).toHaveBeenCalledOnce()
  expect(options.messages.slice(2)).toEqual([
    { role: 'tool', tool_call_id: 'call-0', content: 'Saved' },
    { role: 'tool', tool_call_id: 'call-1', content: expect.stringContaining('cancelled before execution'), isError: true }
  ])
})

test('checkpoint failure cannot leave unexecuted tool calls dangling in live conversation state', async () => {
  const options = setup()
  options.checkpoint.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Storage full'))
  const http = createModelHttp(async () => stream([chunk({ tool_calls: [call(0), call(1)] }, 'tool_calls')]))
  await expect(runAgentTurn({ ...options, http })).rejects.toThrow('Storage full')
  expect(options.write).toHaveBeenCalledOnce()
  expect(options.messages.slice(2).map((message) => message.role === 'tool' ? message.tool_call_id : '')).toEqual(['call-0', 'call-1'])
})

test('checkpoint failure before execution rolls back the unrecorded assistant tool request', async () => {
  const options = setup()
  options.checkpoint.mockRejectedValueOnce(new Error('Storage full'))
  const http = createModelHttp(async () => stream([chunk({ tool_calls: [call()] }, 'tool_calls')]))
  await expect(runAgentTurn({ ...options, http })).rejects.toThrow('Storage full')
  expect(options.write).not.toHaveBeenCalled()
  expect(options.messages).toEqual([{ role: 'user', content: 'Edit the document' }])
})

test('output truncation executes no tools and a missing validation receipt has only two verification continuations', async () => {
  const options = setup()
  await expect(runAgentTurn({ ...options, http: createModelHttp(async () => stream([chunk({ tool_calls: [call()] }, 'length')])) })).rejects.toThrow('output limit')
  expect(options.write).not.toHaveBeenCalled()
  const verifyCompletion = vi.fn(async () => 'Compile the final document')
  await expect(runAgentTurn({ ...options, verifyCompletion,
    http: createModelHttp(async () => stream([chunk({ content: 'Finished' }, 'stop')])) })).rejects.toThrow('did not verify')
  expect(verifyCompletion).toHaveBeenCalledTimes(3)
  expect(options.emit.mock.calls.filter(([event]) => event.type === 'verification')).toHaveLength(2)
})

test('switching to a text connection omits earlier image bytes without rewriting stored conversation history', async () => {
  const options = setup(), requests: ChatMessage[][] = []
  options.messages.push({ role: 'user', content: [{ type: 'text', text: 'Earlier tool images' },
    { type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }] })
  await runAgentTurn({ ...options, http: createModelHttp(async (_, init) => {
    requests.push(JSON.parse(String(init?.body)).messages)
    return stream([chunk({ content: 'Text answer' }, 'stop')])
  }) })
  expect(JSON.stringify(requests[0])).not.toContain('data:image/')
  expect(JSON.stringify(options.messages)).toContain('data:image/png;base64,AA==')
  expect(JSON.stringify(requests[0])).toContain('not available to the current text-only connection')
})

test('every settled API attempt reports usage once, including unavailable counts and rejected output', async () => {
  const options = setup()
  const http = createModelHttp(vi.fn()
    .mockResolvedValueOnce(stream([{ ...chunk({ tool_calls: [call()] }, 'tool_calls'),
      usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 } }]))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(stream([chunk({ content: 'Done' }, 'stop')]))
    .mockResolvedValueOnce(stream([{ ...chunk({ content: 'Cut off' }, 'length'),
      usage: { prompt_tokens: 50, completion_tokens: 100, total_tokens: 150 } }])))
  await expect(runAgentTurn({ ...options, http })).rejects.toThrow('503')
  await runAgentTurn({ ...options, http })
  await expect(runAgentTurn({ ...options, http })).rejects.toThrow('output limit')
  expect(options.emit.mock.calls.flatMap(([event]) => event.type === 'usage' ? [event.usage] : [])).toEqual([
    { input: 20, output: 8, total: 28 }, null, null, { input: 50, output: 100, total: 150 }
  ])
  expect(options.write).toHaveBeenCalledOnce()
})

test('defers a dependent Tylina call emitted in the same model response', async () => {
  const options = setup()
  const calls = [
    { index: 0, id: 'skill-call', type: 'function' as const,
      function: { name: 'tylina', arguments: JSON.stringify({ command: 'skill.read', args: { path: 'typst-slides/SKILL.md' } }) } },
    { index: 1, id: 'template-call', type: 'function' as const,
      function: { name: 'tylina', arguments: JSON.stringify({ command: 'template.list', args: { query: 'slides' } }) } }
  ]
  const registry = new ToolRegistry()
  const executed: string[] = []
  registry.registerTool('tylina', {
    description: 'Tylina', inputSchema: z.object({ command: z.string(), args: z.record(z.string(), z.unknown()) }), annotations
  }, async ({ command }) => { executed.push(command); return { content: [{ type: 'text' as const, text: command }] } })
  const messages = options.messages
  let request = 0
  await runAgentTurn({ ...options, tools: registry, http: createModelHttp(async () => {
    request++
    return request === 1
      ? stream([chunk({ tool_calls: calls }, 'tool_calls')])
      : stream([chunk({ content: 'Done' }, 'stop')])
  }) })
  expect(executed).toEqual(['skill.read'])
  expect(messages.filter((message) => message.role === 'tool').map((message) => message.content)).toEqual([
    'skill.read', expect.stringContaining('Tool deferred')
  ])
})

test('confirms AI SDK image delivery only when the following model request carries the image', async () => {
  const options = setup()
  options.images = true
  const registry = new ToolRegistry()
  registry.registerTool('render', {
    description: 'Render a page', inputSchema: z.object({}), annotations
  }, async () => ({ content: [{ type: 'image' as const, data: 'AA==', mimeType: 'image/png' }] }))
  const events: AgentTurnEvent[] = []
  let request = 0
  await runAgentTurn({ ...options, tools: registry, emit: (event) => {
    events.push(event)
    options.emit(event)
  }, http: createModelHttp(async () => {
    request++
    return request === 1
      ? stream([chunk({ tool_calls: [{ ...call(), function: { name: 'render', arguments: '{}' } }] }, 'tool_calls')])
      : stream([chunk({ content: 'I saw the page.' }, 'stop')])
  }) })
  expect(events).toContainEqual({ type: 'image-delivery', toolCallIds: ['call-0'] })
})

test('Responses mode validates and replays opaque reasoning through the actual SDK tool loop', async () => {
  const options = setup(), requests: any[] = []
  const reasoning = { type: 'reasoning', id: 'rs-one', summary: [{ type: 'summary_text', text: 'Plan' }], encrypted_content: 'opaque-fixture' }
  const call = { type: 'function_call', id: 'fc-one', call_id: 'call-write', name: 'write', arguments: '{"text":"New"}', status: 'completed' }
  const http = createModelHttp(async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)))
    const output = requests.length === 1 ? [reasoning, call] : [{ type: 'message', id: 'msg-done', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: 'Done', annotations: [] }] }]
    return stream([{ type: 'response.completed', response: { status: 'completed', output } }], false)
  })
  await runAgentTurn({ ...options, connection: { ...connection, apiProtocol: 'responses', id: 'fixture', credentialGeneration: 'ec782af0-16a0-40e9-9ff0-cd21dab132fc' }, http })
  expect(options.write).toHaveBeenCalledOnce()
  expect(requests).toHaveLength(2)
  expect(requests[1].input.slice(-3)).toEqual([reasoning, call, { type: 'function_call_output', call_id: call.call_id, output: 'Saved' }])
  expect(options.messages[1]).toHaveProperty('responses_replay.items', [reasoning, call])
})
