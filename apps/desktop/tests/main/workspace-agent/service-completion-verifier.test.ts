import type { SessionUpdate } from '@agentclientprotocol/sdk'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import type {
  AcpRuntime,
  AcpRuntimeCallbacks
} from '../../../src/main/workspace-agent/acp-runtime'
import {
  createWorkspaceAgentService,
  type CreateWorkspaceAgentRuntime
} from '../../../src/main/workspace-agent/service'
import { WORKSPACE_AGENT_CHANNELS } from '../../../src/shared/workspace-agent'

describe('workspace Agent service completion verification', () => {
  let workspaceRootPath: string

  beforeEach(async () => {
    workspaceRootPath = await mkdtemp(join(tmpdir(), 'tylina-agent-verify-'))
  })

  test('continues internally until the latest Typst edit validates', async () => {
    const fixture = createFixture((callbacks, call) => {
      if (call === 1) callbacks.onUpdate(typstEditUpdate())
      if (call === 2) callbacks.onUpdate(validationUpdate(true))
    })
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Update the document.'
    })

    await vi.waitFor(() => {
      expect(fixture.prompt).toHaveBeenCalledTimes(2)
      expect(readSessionState(fixture.owner)).toMatchObject({
        status: 'ready',
        stopReason: 'end_turn'
      })
    })
    expect(fixture.prompt.mock.calls[1]?.[0]).toEqual([
      expect.objectContaining({
        type: 'text',
        text: expect.stringContaining('tylina_validate_document')
      })
    ])
    expect(readUserMessages(fixture.owner)).toEqual(['Update the document.'])
  })

  test('fails the turn instead of accepting an unvalidated Typst edit', async () => {
    const fixture = createFixture((callbacks, call) => {
      if (call === 1) callbacks.onUpdate(typstEditUpdate())
    })
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Update the document.'
    })

    await vi.waitFor(() => {
      expect(fixture.prompt).toHaveBeenCalledTimes(3)
      expect(readSessionState(fixture.owner)).toMatchObject({
        status: 'ready',
        error: expect.stringContaining(
          'no current successful tylina_validate_document result'
        ),
        promptRetryable: false
      })
    })
  })
})

function createFixture(
  updateForCall: (callbacks: AcpRuntimeCallbacks, call: number) => void
) {
  let callbacks!: AcpRuntimeCallbacks
  const prompt = vi.fn<AcpRuntime['prompt']>(async () => {
    updateForCall(callbacks, prompt.mock.calls.length)
    return 'end_turn'
  })
  const runtime = createTestRuntime(prompt)
  const runtimeFactory: CreateWorkspaceAgentRuntime = vi.fn(async (options) => {
    callbacks = options.callbacks
    return runtime
  })
  const owner = {
    id: 71,
    isDestroyed: vi.fn(() => false),
    send: vi.fn(),
    once: vi.fn()
  }
  return {
    owner,
    prompt,
    runtime,
    service: createWorkspaceAgentService({
      createRuntime: runtimeFactory,
      defaultAgentId: 'bundled-codex',
      listAgents: async () => ({
        defaultAgentId: 'bundled-codex',
        agents: []
      }),
      homePath: tmpdir()
    })
  }
}

function createTestRuntime(prompt: AcpRuntime['prompt']): AcpRuntime {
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
    startSession: vi.fn<AcpRuntime['startSession']>(async () => ({
      sessionId: 'acp-session',
      restoration: 'new' as const,
      configOptions: [],
      source: 'none' as const
    })),
    listSessions: vi.fn<AcpRuntime['listSessions']>(
      async () => ({ sessions: [], nextCursor: null })
    ),
    restoreSession: vi.fn<AcpRuntime['restoreSession']>(async (sessionId) => ({
      sessionId,
      restoration: 'loaded' as const,
      configOptions: [],
      source: 'none' as const
    })),
    resumeSession: vi.fn<AcpRuntime['resumeSession']>(async (sessionId) => ({
      sessionId,
      restoration: 'resumed' as const,
      configOptions: [],
      source: 'none' as const
    })),
    deleteSession: vi.fn<AcpRuntime['deleteSession']>(async () => undefined),
    setConfigOption: vi.fn<AcpRuntime['setConfigOption']>(async () => ({
      configOptions: [],
      source: 'none' as const
    })),
    prompt,
    cancel: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined)
  }
}

function typstEditUpdate(): SessionUpdate {
  return {
    sessionUpdate: 'tool_call',
    toolCallId: 'edit-main',
    title: 'Editing files',
    kind: 'edit',
    status: 'completed',
    content: [{
      type: 'diff',
      path: 'main.typ',
      oldText: '= Before\n',
      newText: '= After\n'
    }]
  }
}

function validationUpdate(valid: boolean): SessionUpdate {
  return {
    sessionUpdate: 'tool_call',
    toolCallId: 'validate-main',
    title: 'mcp.Tylina.tylina_validate_document',
    kind: 'execute',
    status: valid ? 'completed' : 'failed',
    rawInput: {
      server: 'Tylina',
      tool: 'tylina_validate_document',
      arguments: {}
    },
    rawOutput: {
      result: {
        structuredContent: { valid, mainFile: 'main.typ' },
        ...(valid ? {} : { isError: true })
      },
      error: null
    }
  }
}

function readEvents(owner: { send: ReturnType<typeof vi.fn> }) {
  return owner.send.mock.calls
    .filter(([channel]) => channel === WORKSPACE_AGENT_CHANNELS.event)
    .map(([, event]) => event)
}

function readSessionState(owner: { send: ReturnType<typeof vi.fn> }) {
  return readEvents(owner).filter((event) => event.type === 'session-state').at(-1)
}

function readUserMessages(owner: { send: ReturnType<typeof vi.fn> }): string[] {
  return readEvents(owner)
    .filter((event) => event.type === 'user-message')
    .map((event) => event.text)
}
