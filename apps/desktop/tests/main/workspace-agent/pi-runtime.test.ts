import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { expect, test, vi } from 'vitest'
import { z } from 'zod'
import { ToolRegistry } from '@tylina/agent-tools/registry'
import { createModelHttp } from '@tylina/agent-harness/http'
import type { ChatRequest } from '@tylina/agent-harness/protocol'
import type { SessionUpdate } from '@agentclientprotocol/sdk'
import { createDesktopPiRuntime } from '../../../src/main/workspace-agent/pi-runtime'
import type { AgentModelConnection } from '@tylina/editor-host/agent-models'

function response(delta: object, finish_reason: string) {
  return new Response('data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\n\ndata: [DONE]\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } })
}

test('built-in native Agent streams, invokes tools, lists multiple conversations, restores, continues and deletes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-native-pi-'))
  const requests: ChatRequest[] = [], updates: SessionUpdate[] = [], active = new Map<string, string>()
  let online = true, hasKey = true, catalogRequests = 0, credentialReads = 0
  const connection = { id: randomUUID(), name: 'Test API', baseUrl: 'https://example.test/v1/', model: 'fixture',
    apiProtocol: 'chat-completions', thinking: 'default', images: false, keyStorage: 'session', hasKey: true, archived: false } satisfies AgentModelConnection
  const execute = vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'Changed the document.' }] }))
  const tools = new ToolRegistry()
  tools.registerTool('write', { inputSchema: z.object({ file_path: z.string(), content: z.string() }), description: 'Write document',
    annotations: { title: 'Write', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } }, execute)
  const http = createModelHttp(async (_url, init) => {
    if (init?.method !== 'POST') catalogRequests++
    if (!online) throw new Error('Fixture provider unavailable')
    if (init?.method !== 'POST') return new Response(JSON.stringify({ data: [{ id: 'fixture' }, { id: 'other' }] }), { headers: { 'Content-Type': 'application/json' } })
    requests.push(JSON.parse(String(init.body)))
    return requests.length === 1
      ? response({ tool_calls: [{ index: 0, id: 'write-1', type: 'function', function: { name: 'write',
        arguments: '{"file_path":"main.typ","content":"= New"}' } }] }, 'tool_calls')
      : response({ content: 'Completed.' }, 'stop')
  })
  const make = () => createDesktopPiRuntime({ connection: { ...connection, hasKey }, async resolveConnection() {
    credentialReads++
    if (!hasKey) throw new Error('No persisted key')
    return {
    ...connection, apiKey: 'fixture-key', credentialGeneration: randomUUID(), signal: new AbortController().signal
  } }, sessionsRoot: join(root, 'sessions'), cwd: root, callbacks: { onUpdate: update => updates.push(update),
    onUnexpectedExit: vi.fn(), requestPermission: vi.fn() }, openSessions: active,
    async openTools() { return { tools, instructions: 'Edit the test document.', close: async () => {} } }, http })
  const first = make(), second = make()
  let third: ReturnType<typeof make> | undefined
  try {
    const created = await first.startSession(root)
    expect(created.sessionId).toBeTruthy()
    expect(await first.prompt([{ type: 'text', text: 'Write the document' }])).toBe('end_turn')
    expect(execute).toHaveBeenCalledTimes(1)
    expect(updates.some(update => update.sessionUpdate === 'tool_call_update' && update.status === 'completed')).toBe(true)
    expect(updates.some(update => update.sessionUpdate === 'agent_message_chunk')).toBe(true)
    await first.close()
    const before = [catalogRequests, credentialReads, requests.length]
    online = false
    const another = await second.startSession(root)
    expect(another.sessionId).not.toBe(created.sessionId)
    expect((await second.listSessions(root)).sessions.map(session => session.sessionId)).toEqual(expect.arrayContaining([created.sessionId, another.sessionId]))
    expect([catalogRequests, credentialReads, requests.length]).toEqual(before)
    // Reopen in a process with no app-session key and no reachable provider.
    // Listing and replay should be local even though a new turn cannot proceed.
    hasKey = false
    third = make()
    updates.length = 0
    expect((await third.restoreSession(created.sessionId, root)).restoration).toBe('loaded')
    expect(updates.some(update => update.sessionUpdate === 'user_message_chunk' && update.content.type === 'text' && update.content.text === 'Write the document')).toBe(true)
    expect([catalogRequests, credentialReads, requests.length]).toEqual(before)
    expect(updates.some(update => update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text' && update.content.text === 'Completed.')).toBe(true)
    await expect(third.prompt([{ type: 'text', text: 'Continue' }])).rejects.toThrow('Configure a valid API key')
    expect(requests.length).toBe(before[2])
    hasKey = true
    await expect(third.prompt([{ type: 'text', text: 'Continue' }])).rejects.toThrow('Fixture provider unavailable')
    online = true
    expect(await third.prompt([{ type: 'text', text: 'Continue' }])).toBe('end_turn')
    expect(requests.at(-1)?.messages.some(message => message.role === 'assistant' && message.content === 'Completed.')).toBe(true)
    expect(execute).toHaveBeenCalledTimes(1)
    await third.close()
    await second.deleteSession(created.sessionId)
    expect((await second.listSessions(root)).sessions.map(session => session.sessionId)).not.toContain(created.sessionId)
  } finally { await Promise.allSettled([first.close(), second.close(), third?.close()]); await rm(root, { force: true, recursive: true }) }
})
