import type { ListSessionsResponse } from '@agentclientprotocol/sdk'
import { describe, expect, test, vi } from 'vitest'

import type {
  AcpRuntime
} from '../../../src/main/workspace-agent/acp-runtime'
import {
  createWorkspaceAgentService
} from '../../../src/main/workspace-agent/service'

describe('workspace Agent session listing', () => {
  test('coalesces duplicate refreshes while one ACP request is pending', async () => {
    const listing = deferred<ListSessionsResponse>()
    const runtime = createRuntime()
    runtime.listSessions.mockReturnValueOnce(listing.promise)
    const service = createWorkspaceAgentService({
      createRuntime: vi.fn(async () => runtime),
      defaultAgentId: 'bundled-codex',
      listAgents: async () => ({
        defaultAgentId: 'bundled-codex',
        agents: []
      }),
      readSourceRevision: async () => null
    })
    const owner = {
      id: 1,
      isDestroyed: vi.fn(() => false),
      send: vi.fn(),
      once: vi.fn()
    }
    const session = await service.create(owner, {
      workspaceRootPath: '/workspace'
    })

    const first = service.listSessions(owner, { sessionId: session.id })
    const duplicate = service.listSessions(owner, { sessionId: session.id })
    await Promise.resolve()

    expect(runtime.listSessions).toHaveBeenCalledTimes(1)
    listing.resolve({
      sessions: [{
        sessionId: 'stored-session',
        cwd: '/workspace',
        title: 'Stored conversation'
      }],
      nextCursor: null
    })
    const [firstResult, duplicateResult] = await Promise.all([
      first,
      duplicate
    ])
    expect(duplicateResult).toEqual(firstResult)

    await service.listSessions(owner, { sessionId: session.id })
    expect(runtime.listSessions).toHaveBeenCalledTimes(2)
  })

  test('releases a coalesced refresh after the ACP request fails', async () => {
    const listing = deferred<ListSessionsResponse>()
    const runtime = createRuntime()
    runtime.listSessions.mockReturnValueOnce(listing.promise)
    const service = createWorkspaceAgentService({
      createRuntime: vi.fn(async () => runtime),
      defaultAgentId: 'bundled-codex',
      listAgents: async () => ({
        defaultAgentId: 'bundled-codex',
        agents: []
      }),
      readSourceRevision: async () => null
    })
    const owner = {
      id: 2,
      isDestroyed: vi.fn(() => false),
      send: vi.fn(),
      once: vi.fn()
    }
    const session = await service.create(owner, {
      workspaceRootPath: '/workspace'
    })
    const first = service.listSessions(owner, { sessionId: session.id })
    const duplicate = service.listSessions(owner, { sessionId: session.id })

    listing.reject(new Error('ACP unavailable'))
    const settled = await Promise.allSettled([first, duplicate])
    expect(settled.map((result) => result.status)).toEqual([
      'rejected',
      'rejected'
    ])

    await service.listSessions(owner, { sessionId: session.id })
    expect(runtime.listSessions).toHaveBeenCalledTimes(2)
  })
})

function createRuntime() {
  return {
    agentName: 'Codex',
    protocolVersion: 1,
    authMethods: [],
    sessionCapabilities: {
      listSessions: true,
      loadSession: true,
      resumeSession: true,
      deleteSession: true
    },
    authenticate: vi.fn(async () => undefined),
    startSession: vi.fn(async () => ({
      sessionId: 'active-session',
      restoration: 'new' as const,
      configOptions: [],
      source: 'none' as const
    })),
    listSessions: vi.fn<AcpRuntime['listSessions']>(async () => ({
      sessions: [],
      nextCursor: null
    })),
    restoreSession: vi.fn<AcpRuntime['restoreSession']>(async (sessionId) => ({
      sessionId,
      restoration: 'loaded',
      configOptions: [],
      source: 'none'
    })),
    resumeSession: vi.fn<AcpRuntime['resumeSession']>(async (sessionId) => ({
      sessionId,
      restoration: 'resumed',
      configOptions: [],
      source: 'none'
    })),
    deleteSession: vi.fn(async () => undefined),
    setConfigOption: vi.fn(async () => ({
      configOptions: [],
      source: 'none' as const
    })),
    prompt: vi.fn(async () => 'end_turn' as const),
    cancel: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined)
  } satisfies AcpRuntime
}

function deferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
  reject(error: Error): void
} {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((next, fail) => {
    resolve = next
    reject = fail
  })
  return { promise, reject, resolve }
}
