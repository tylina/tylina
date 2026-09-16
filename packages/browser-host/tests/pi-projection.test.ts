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
    { kind: 'tool', id: 'first:reused', name: 'Write workspace file', edit: true, input: '{"text":"one"}', status: 'completed', output: 'saved one' },
    { kind: 'tool', id: 'second:reused', name: 'Write workspace file', edit: true, input: '{"text":"two"}', status: 'completed', output: 'saved two' }
  ])
  expect(result.usage.reported).toBe(0)
  expect(result.usage.complete).toBe(false)
  expect(snapshot).toEqual(before)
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
