import { expect, test } from 'vitest'
import { createTylinaToolDefinitions } from '@tylina/agent-tools/catalog'
import { ToolRegistry } from '@tylina/agent-tools/registry'
import { projectPiConversation } from '../src/agent/pi/projection'
import { createPiToolInfoResolver } from '../src/agent/pi/tool-info'

type Snapshot = Parameters<typeof projectPiConversation>[0]
type Entry = Extract<Snapshot['transcript'][number], { type: 'message' }>
const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }
const entry = (id: string, message: Entry['message']): Entry => ({ id, type: 'message', message, parentId: null, seq: 1, timestamp: 1 })
const assistant = (id: string, args: object) => entry(id, { role: 'assistant', api: 'fixture', provider: 'fixture', model: 'fixture',
  usage, stopReason: 'toolUse', timestamp: 1, content: [{ type: 'toolCall', id: 'reused', name: 'write', arguments: args }] })
const receipt = (id: string, text: string) => entry(id, { role: 'toolResult', toolCallId: 'reused', toolName: 'write',
  isError: false, timestamp: 1, content: [{ type: 'text', text }] })

test('Pi history scopes repeated provider call IDs to their actual assistant entries', () => {
  const snapshot = { transcript: [assistant('first', { text: 'one' }), receipt('result-1', 'saved one'),
    assistant('second', { text: 'two' }), receipt('result-2', 'saved two')], operation: null }
  const before = structuredClone(snapshot)
  const result = projectPiConversation(snapshot, () => ({ title: 'Write workspace file', edit: true }))
  expect(result.journal).toEqual([
    { kind: 'tool', id: 'first:reused', name: 'Write workspace file', edit: true,
      invocation: {
        name: 'write', argumentsJson: '{"text":"one"}', truncated: false, omissions: []
      },
      input: 'Write arguments:\nText: one', status: 'completed', output: 'saved one' },
    { kind: 'tool', id: 'second:reused', name: 'Write workspace file', edit: true,
      invocation: {
        name: 'write', argumentsJson: '{"text":"two"}', truncated: false, omissions: []
      },
      input: 'Write arguments:\nText: two', status: 'completed', output: 'saved two' }
  ])
  expect(result.usage.reported).toBe(0)
  expect(result.usage.complete).toBe(false)
  expect(snapshot).toEqual(before)
})

test('restores legacy Tylina JSON envelopes through the readable result renderer', () => {
  const value = { valid: true, mainFile: 'main.typ' }
  const snapshot = {
    transcript: [
      entry('request', { role: 'assistant', api: 'fixture', provider: 'fixture', model: 'fixture',
        usage, stopReason: 'toolUse', timestamp: 1, content: [{ type: 'toolCall', id: 'legacy',
          name: 'tylina', arguments: { command: 'document.validate', args: {} } }] }),
      entry('result', { role: 'toolResult', toolCallId: 'legacy', toolName: 'tylina', isError: false,
        timestamp: 1, details: value, content: [{ type: 'text', text: JSON.stringify(value) }] })
    ],
    operation: null
  }

  expect(projectPiConversation(snapshot).journal).toContainEqual(expect.objectContaining({
    kind: 'tool', output: 'Compilation succeeded: main.typ.'
  }))
})

test('does not rewrite authored JSON that differs from Pi structured details', () => {
  const snapshot = {
    transcript: [
      entry('request', { role: 'assistant', api: 'fixture', provider: 'fixture', model: 'fixture',
        usage, stopReason: 'toolUse', timestamp: 1, content: [{ type: 'toolCall', id: 'json',
          name: 'tylina', arguments: { command: 'document.validate', args: {} } }] }),
      entry('result', { role: 'toolResult', toolCallId: 'json', toolName: 'tylina', isError: false,
        timestamp: 1, details: { valid: true, mainFile: 'main.typ' },
        content: [{ type: 'text', text: '{"authored":"JSON"}' }] })
    ],
    operation: null
  }

  expect(projectPiConversation(snapshot).journal).toContainEqual(expect.objectContaining({
    kind: 'tool', output: '{"authored":"JSON"}'
  }))
})

test('the visible user prompt comes from its durable metadata rather than expanded model instructions', () => {
  const prompt = { kind: 'user', id: 'request', text: '我的问题', skill: null, attachments: [] }
  const message = Object.assign({ role: 'user' as const, content: 'Expanded context with private document references', timestamp: 1 }, { tylinaPrompt: prompt })
  const response = Object.assign({ role: 'assistant' as const, api: 'fixture', provider: 'fixture', model: 'fixture',
    usage, stopReason: 'stop' as const, timestamp: 1, content: [{ type: 'text' as const, text: 'Answer' }] },
  { tylinaUsage: { input: 20, output: 8, total: 28 } })
  const result = projectPiConversation({ transcript: [entry('user-entry', message), entry('answer', response)], operation: null })
  expect(result.journal[0]).toEqual({ ...prompt, id: 'user-entry' })
  expect(result.usage).toEqual({ attempts: 1, reported: 1, complete: true, input: 20, output: 8, total: 28,
    last: { model: 'fixture', input: 20, output: 8, total: 28 } })
})

test('unacknowledged tools require review and unmatched receipts cannot fabricate history', () => {
  const view = projectPiConversation({ transcript: [assistant('request', {})], operation: null })
  expect(view.journal[0]).toMatchObject({ kind: 'tool', status: 'failed', output: expect.stringContaining('may have completed') })
  expect(() => projectPiConversation({ transcript: [receipt('orphan', 'must not be invented')], operation: null })).toThrow('unmatched')
})

test('restored tool cards preserve delivery facts and keep legacy delivery unknown', () => {
  const rendered = entry('rendered', { role: 'toolResult', toolCallId: 'reused', toolName: 'write',
    isError: false, timestamp: 1, content: [
      { type: 'text', text: 'Rendered page 1.' },
      { type: 'image', mimeType: 'image/png', data: 'private-image-bytes' }
  ] })
  const snapshot = { transcript: [assistant('request', {}), rendered], operation: null }
  const live = projectPiConversation(snapshot, undefined, 'included')
  const preserved = projectPiConversation(
    snapshot,
    createPiToolInfoResolver({
      tools: new ToolRegistry(),
      operations: createTylinaToolDefinitions(),
      previous: live.journal
    }),
    'withheld'
  ).journal[0]
  const legacyPrevious = structuredClone(live.journal)
  const legacyTool = legacyPrevious[0]
  if (!legacyTool || legacyTool.kind !== 'tool') {
    throw new Error('Expected a projected tool receipt')
  }
  delete legacyTool.imageDelivery
  const legacy = projectPiConversation(
    snapshot,
    createPiToolInfoResolver({
      tools: new ToolRegistry(),
      operations: createTylinaToolDefinitions(),
      previous: legacyPrevious
    }),
    'included'
  ).journal[0]

  expect(preserved).toMatchObject({
    kind: 'tool',
    imageDelivery: 'included',
    output: expect.stringContaining('included 1 image')
  })
  expect(legacy).toMatchObject({
    kind: 'tool',
    imageDelivery: 'unknown',
    output: expect.stringContaining('unknown for 1 image')
  })
  expect(JSON.stringify([preserved, legacy])).not.toContain('private-image-bytes')
})

test('restored aggregate Tylina calls retain their invocation-specific impact', () => {
  const message = { role: 'assistant' as const, api: 'fixture', provider: 'fixture', model: 'fixture', usage,
    stopReason: 'toolUse' as const, timestamp: 1, content: [
      { type: 'toolCall' as const, id: 'validate', name: 'tylina',
        arguments: { command: 'document.validate', args: {} } },
      { type: 'toolCall' as const, id: 'set-view', name: 'tylina',
        arguments: { command: 'view.set', args: { target: 'agent', value: true } } }
    ] }
  const resolver = createPiToolInfoResolver({
    tools: new ToolRegistry(),
    operations: createTylinaToolDefinitions(),
    previous: []
  })

  const result = projectPiConversation({ transcript: [entry('answer', message)], operation: null }, resolver)

  expect(result.journal).toEqual([
    expect.objectContaining({ id: 'answer:validate', name: 'Validate document', edit: false }),
    expect.objectContaining({ id: 'answer:set-view', name: 'Set application view', edit: true })
  ])
})
