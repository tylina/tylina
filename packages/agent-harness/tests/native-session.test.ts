import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { NodeExecutionEnv, BACKGROUND_CONTEXT } from '@earendil-works/pi-agent-core/node'
import { ToolRegistry } from '@tylina/agent-tools/registry'
import { z } from 'zod'
import { expect, test, vi } from 'vitest'
import { openPiSession } from '../src/pi/runtime'
import { browserPiModel } from '../src/pi/catalog'
import { createModelHttp } from '../src/http'
import type { ChatRequest } from '../src/protocol'
import type { AgentTurnEvent } from '../src/events'

const stream = (delta: object, finish_reason: string) => new Response(
  'data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\n\ndata: [DONE]\n\n',
  { headers: { 'Content-Type': 'text/event-stream' } }
)

test('native Pi storage restores history and executes validated tools with the same model transport', async () => {
  const storage = await mkdtemp(join(tmpdir(), 'tylina-pi-native-'))
  const sessionId = randomUUID(), model = browserPiModel('fixture', randomUUID())
  const requests: ChatRequest[] = [], events: AgentTurnEvent[] = []
  const tools = new ToolRegistry()
  const execute = vi.fn(async ({ text }: { text: string }) => ({
    content: [{ type: 'text' as const, text: 'Stored ' + text }]
  }))
  tools.registerTool('write', {
    description: 'Write a synthetic document', inputSchema: z.object({ text: z.string() }),
    annotations: { title: 'Write', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }, execute)
  const http = createModelHttp(async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)))
    return requests.length === 1
      ? stream({ tool_calls: [{ index: 0, id: 'fixture-write', type: 'function', function: {
        name: 'write', arguments: JSON.stringify({ text: 'content' })
      } }] }, 'tool_calls')
      : stream({ content: 'Saved.' }, 'stop')
  })
  async function open(createIfMissing: boolean) {
    return openPiSession({ fileSystem: new NodeExecutionEnv({ cwd: storage }), sessionsRoot: join(storage, 'sessions'),
      rootPath: storage, sessionId, createIfMissing, model, connection: { baseUrl: 'https://example.test/v1', apiKey: 'fixture-key' },
      request: { model: model.id }, http, signal: new AbortController().signal, images: false,
      systemPrompt: 'Use the available document tool.', tools, emit: (event) => events.push(event),
      async verifyCompletion() { return null }
    })
  }
  try {
    const initial = await open(true)
    try {
      await initial.prompt('Write content', randomUUID())
      await initial.harness.setName('Fixture conversation', BACKGROUND_CONTEXT)
    } finally { await initial.close() }
    expect(execute).toHaveBeenCalledTimes(1)
    expect(events.some(event => event.type === 'tool' && event.status === 'completed')).toBe(true)
    expect(requests[1].messages).toContainEqual({ role: 'tool', tool_call_id: 'fixture-write', content: 'Stored content' })
    const restored = await open(false)
    try {
      expect(await restored.harness.getName(BACKGROUND_CONTEXT)).toBe('Fixture conversation')
      await restored.prompt('Continue', randomUUID())
      expect(requests[2].messages.some(message => message.role === 'user' && message.content === 'Write content')).toBe(true)
      expect(requests[2].messages.some(message => message.role === 'assistant' && message.content === 'Saved.')).toBe(true)
    } finally { await restored.close() }
    expect(execute).toHaveBeenCalledTimes(1)
  } finally { await rm(storage, { recursive: true, force: true }) }
})
