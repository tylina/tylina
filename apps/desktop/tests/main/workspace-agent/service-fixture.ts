import { tmpdir } from 'node:os'
import { vi } from 'vitest'

import { WORKSPACE_AGENT_CHANNELS } from '@tylina/editor-host/workspace-agent'
import type {
  AcpRuntime,
  AcpRuntimeCallbacks
} from '../../../src/main/workspace-agent/acp-runtime'
import {
  createWorkspaceAgentService,
  type CreateWorkspaceAgentRuntime
} from '../../../src/main/workspace-agent/service'

export function createWorkspaceAgentServiceFixture({
  startSession = vi.fn<AcpRuntime['startSession']>(async () => ({
    sessionId: 'acp-session',
    restoration: 'new' as const,
    configOptions: [],
    source: 'none' as const
  })),
  draftsDirPath
}: {
  startSession?: ReturnType<typeof vi.fn<AcpRuntime['startSession']>>
  draftsDirPath?: string
} = {}) {
  let callbacks!: AcpRuntimeCallbacks
  const prompt = deferred<'end_turn'>()
  const runtime = {
    agentName: 'Codex',
    protocolVersion: 1,
    authMethods: [{
      id: 'chatgpt',
      name: 'Sign in with ChatGPT',
      description: 'Use an existing ChatGPT account'
    }],
    sessionCapabilities: {
      listSessions: true,
      loadSession: true,
      resumeSession: true,
      deleteSession: true
    },
    authenticate: vi.fn(async () => undefined),
    startSession,
    listSessions: vi.fn<AcpRuntime['listSessions']>(async () => ({
      sessions: [],
      nextCursor: null
    })),
    restoreSession: vi.fn<AcpRuntime['restoreSession']>(async (sessionId) => ({
      sessionId,
      restoration: 'loaded',
      configOptions: [],
      source: 'none' as const
    })),
    resumeSession: vi.fn<AcpRuntime['resumeSession']>(async (sessionId) => ({
      sessionId,
      restoration: 'resumed',
      configOptions: [],
      source: 'none' as const
    })),
    deleteSession: vi.fn<AcpRuntime['deleteSession']>(async () => undefined),
    setConfigOption: vi.fn<AcpRuntime['setConfigOption']>(async () => ({
      configOptions: [],
      source: 'none' as const
    })),
    prompt: vi.fn(() => prompt.promise),
    cancel: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined)
  } satisfies AcpRuntime
  const createRuntime: CreateWorkspaceAgentRuntime = vi.fn(async (options) => {
    callbacks = options.callbacks
    return runtime
  })
  const owner = {
    id: 7,
    isDestroyed: vi.fn(() => false),
    send: vi.fn(),
    once: vi.fn()
  }
  return {
    owner,
    runtime,
    prompt,
    createRuntime,
    get callbacks() {
      return callbacks
    },
    service: createWorkspaceAgentService({
      createRuntime,
      defaultAgentId: 'bundled-codex',
      readSourceRevision: async () => null,
      listAgents: async () => ({
        defaultAgentId: 'bundled-codex',
        agents: [{
          id: 'bundled-codex',
          name: 'Codex',
          description: null,
          source: 'bundled',
          launchHint: null
        }]
      }),
      homePath: tmpdir(),
      draftsDirPath
    })
  }
}

export function readWorkspaceAgentEvents(
  owner: { send: ReturnType<typeof vi.fn> }
) {
  return owner.send.mock.calls
    .filter(([channel]) => channel === WORKSPACE_AGENT_CHANNELS.event)
    .map(([, event]) => event)
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}
