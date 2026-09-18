import { afterEach, expect, test, vi } from 'vitest'

import { createSkillResourceReader } from '@tylina/agent-tools/skills'
import type { StoredAgentSession } from '../src/agent/storage'

const fixtures = vi.hoisted(() => ({
  sessions: new Map<string, StoredAgentSession>()
}))

vi.mock('../src/agent/storage', () => ({
  createAgentSessionStorage: () => ({
    async save(value: StoredAgentSession) {
      const next = structuredClone(value)
      next.revision += 1
      fixtures.sessions.set(next.id, next)
      value.revision = next.revision
    },
    async read(id: string) {
      return structuredClone(fixtures.sessions.get(id) ?? null)
    },
    async recover(id: string) {
      return structuredClone(fixtures.sessions.get(id) ?? null)
    },
    async list() { return [] },
    async remove(id: string) { fixtures.sessions.delete(id) },
    dispose() {}
  })
}))

vi.mock('../src/agent/workspace', () => ({
  createAgentWorkspace: () => ({
    snapshot: () => ({
      rootPath: '/workspace',
      rootAccess: 'memory',
      mainFilePath: '/workspace/main.typ',
      activeSourceFilePath: '/workspace/main.typ',
      files: {
        '/workspace/main.typ': { path: '/workspace/main.typ', contents: '' }
      },
      resources: {},
      folders: [],
      filePaths: ['/workspace/main.typ']
    }),
    sourceIdentity: () => ({ rootPath: '/workspace', sourceRevision: 0 })
  })
}))

vi.mock('../src/agent/pi/session', () => ({
  readBrowserPiConversation: async () => undefined,
  runBrowserPiTurn: async () => { throw new Error('not reached') }
}))

function memoryStorage(): Storage {
  const values = new Map<string, string>()
  return {
    get length() { return values.size },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: (key) => { values.delete(key) },
    clear: () => values.clear()
  }
}

afterEach(() => {
  fixtures.sessions.clear()
  vi.unstubAllGlobals()
})

test('Stop cancels selected Skill preload after the turn enters running', async () => {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('localStorage', memoryStorage())
  vi.stubGlobal('sessionStorage', memoryStorage())
  const modelRequest = vi.fn(async () => {
    throw new Error('The model request must not start during Skill preload')
  })
  vi.stubGlobal('fetch', modelRequest)
  vi.stubGlobal('navigator', {
    locks: {
      request: async (
        _name: string,
        _options: unknown,
        run: (lock: object) => Promise<unknown>
      ) => run({})
    }
  })
  const events: Array<{ type: string; status?: string | null }> = []
  let beginRead!: () => void
  const reading = new Promise<void>((resolve) => { beginRead = resolve })
  let observedSignal: AbortSignal | undefined
  const readSkillResource = createSkillResourceReader({
    read: async (_path, _limit, signal) => {
      observedSignal = signal
      beginRead()
      return new Promise<Uint8Array<ArrayBuffer>>(() => undefined)
    }
  })
  const { createBrowserAgentService } = await import('../src/agent/service')
  const service = createBrowserAgentService({
    storageName: 'skill-cancellation-test',
    store: {} as never,
    lifecycle: {} as never,
    intelligence: {} as never,
    readSkillResource,
    listSkillResources: async () => [],
    managedSkills: {} as never,
    templates: {} as never,
    packages: {} as never,
    pdfOcrRuntimeAssets: {} as never,
    showSettings() {},
    download() {},
    workspaceLabel: () => 'Workspace',
    emit: (event) => { events.push(event) },
    changed() {},
    control: async () => { throw new Error('not reached') }
  })
  try {
    const connection = await service.connections.save({
      id: null,
      name: 'Model',
      baseUrl: 'https://model.test/v1',
      model: 'model',
      images: false,
      thinking: 'default',
      keyStorage: 'tab',
      apiKey: 'test-key'
    })
    const stored: StoredAgentSession = {
      version: 1,
      revision: 0,
      id: '11111111-1111-4111-8111-111111111111',
      rootPath: '/workspace',
      connectionId: connection.id,
      title: 'Conversation',
      model: 'model',
      updatedAt: 0,
      outcome: { status: 'idle', error: null },
      messages: [],
      journal: [],
      harness: 'pi'
    }
    fixtures.sessions.set(stored.id, stored)
    const opened = await service.savedSessions.open({
      workspaceRootPath: '/workspace',
      agentSessionId: stored.id
    })
    expect(opened.status).toBe('restored')
    if (opened.status !== 'restored') throw new Error('Expected restored session')

    const prompting = service.api.prompt({
      sessionId: opened.descriptor.id,
      prompt: '写一个小星星乐谱',
      skill: { id: 'engrave-music', target: 'blank' }
    })
    await reading
    expect(events.some((event) =>
      event.type === 'session-state' && event.status === 'running'
    )).toBe(true)

    await Promise.all([
      prompting,
      service.api.cancel({ sessionId: opened.descriptor.id })
    ])

    expect(observedSignal?.aborted).toBe(true)
    expect(events.filter((event) => event.type === 'user-message')).toEqual([])
    expect(modelRequest).not.toHaveBeenCalled()
    expect(events.at(-1)).toMatchObject({
      type: 'session-state',
      status: 'ready'
    })
  } finally {
    service.dispose()
  }
})
