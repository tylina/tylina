import { expect, test } from 'vitest'

import { repairInterruptedSession, type StoredAgentSession } from '../src/agent/storage'

test('repairs a missing tool result with bounded semantic error text', () => {
  const session: StoredAgentSession = {
    version: 1,
    revision: 0,
    id: '5bf478bb-4732-4708-a48d-3eec9a72b66f',
    rootPath: '/workspace',
    connectionId: '3e9f31c8-85d4-4c32-b71b-2c85b28457cf',
    title: 'Interrupted session',
    model: 'model',
    updatedAt: 0,
    outcome: { status: 'running', error: null },
    messages: [{ role: 'assistant', content: null, tool_calls: [{
      id: 'call-1', type: 'function', function: { name: 'write', arguments: '{"text":"new"}' }
    }] }],
    journal: []
  }

  expect(repairInterruptedSession(session)).toBe(true)
  const repaired = session.messages[1]
  expect(repaired).toMatchObject({
    role: 'tool',
    tool_call_id: 'call-1',
    isError: true,
    content: expect.stringContaining('may have completed')
  })
  if (!repaired || repaired.role !== 'tool') throw new Error('Expected a repaired tool result')
  expect(repaired.content).not.toMatch(/^\s*[{[]/)
})
