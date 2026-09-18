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
import { WORKSPACE_AGENT_CHANNELS } from '@tylina/editor-host/workspace-agent'
import { TYLINA_MCP_SOURCE_REVISION_META_KEY } from '@tylina/agent-tools/ports'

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
        text: expect.stringContaining('document.validate')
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
          'no current successful document.validate result'
        ),
        promptRetryable: false
      })
    })
  })

  test('requires visual receipts for a creative Skill only when ACP advertises images', async () => {
    const fixture = createFixture((callbacks, call) => {
      if (call === 1) {
        callbacks.onUpdate(typstEditUpdate())
        callbacks.onUpdate(validationUpdate(true))
      }
      if (call === 2) {
        callbacks.onUpdate(summaryUpdate())
        callbacks.onUpdate(pageUpdate())
      }
    }, true)
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Write a concise CV.',
      skill: { id: 'write-cv', target: 'blank' }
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
        text: expect.stringContaining('render.summary')
      })
    ])
  })

  test.each([
    {
      name: 'the ACP Agent does not advertise images',
      image: false,
      skill: { id: 'write-cv' as const, target: 'blank' as const }
    },
    {
      name: 'the selected Skill is review-only',
      image: true,
      skill: { id: 'review-exam' as const, target: 'document' as const }
    }
  ])('does not force visual receipts when $name', async ({ image, skill }) => {
    const fixture = createFixture((callbacks) => {
      callbacks.onUpdate(typstEditUpdate())
      callbacks.onUpdate(validationUpdate(true))
    }, image)
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Handle the selected task.',
      skill
    })

    await vi.waitFor(() => {
      expect(fixture.prompt).toHaveBeenCalledOnce()
      expect(readSessionState(fixture.owner)).toMatchObject({
        status: 'ready',
        stopReason: 'end_turn'
      })
    })
  })
})

function createFixture(
  updateForCall: (callbacks: AcpRuntimeCallbacks, call: number) => void,
  image = false
) {
  let callbacks!: AcpRuntimeCallbacks
  let sourceRevision = 1
  const prompt = vi.fn<AcpRuntime['prompt']>(async () => {
    if (prompt.mock.calls.length === 1) sourceRevision = 2
    updateForCall(callbacks, prompt.mock.calls.length)
    return 'end_turn'
  })
  const runtime = createTestRuntime(prompt, image)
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
      readSourceRevision: async () => sourceRevision,
      listAgents: async () => ({
        defaultAgentId: 'bundled-codex',
        agents: []
      }),
      homePath: tmpdir()
    })
  }
}

function createTestRuntime(
  prompt: AcpRuntime['prompt'],
  image = false
): AcpRuntime {
  return {
    agentName: 'Codex',
    protocolVersion: 1,
    authMethods: [],
    promptCapabilities: { image },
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
    title: 'mcp.Tylina.tylina',
    kind: 'execute',
    status: valid ? 'completed' : 'failed',
    rawInput: {
      server: 'Tylina',
      tool: 'tylina',
      arguments: { command: 'document.validate' }
    },
    rawOutput: {
      result: {
        structuredContent: { valid, mainFile: 'main.typ' },
        _meta: { [TYLINA_MCP_SOURCE_REVISION_META_KEY]: 2 },
        ...(valid ? {} : { isError: true })
      },
      error: null
    }
  }
}

function summaryUpdate(): SessionUpdate {
  return completionReceiptUpdate('render.summary', 'summary-main', {
    valid: true,
    mainFile: 'main.typ',
    pageCount: 1
  }, [{
    type: 'text',
    text: 'Document has one page.'
  }])
}

function pageUpdate(): SessionUpdate {
  return completionReceiptUpdate('render.page', 'page-main', {
    valid: true,
    mainFile: 'main.typ',
    page: 1
  }, [{
    type: 'image',
    mimeType: 'image/png',
    data: 'page-image-bytes'
  }])
}

function completionReceiptUpdate(
  command: string,
  toolCallId: string,
  structuredContent: Record<string, unknown>,
  content: Array<Record<string, unknown>>
): SessionUpdate {
  return {
    sessionUpdate: 'tool_call_update',
    toolCallId,
    title: 'mcp.Tylina.tylina',
    kind: 'execute',
    status: 'completed',
    rawInput: {
      server: 'Tylina',
      tool: 'tylina',
      arguments: { command }
    },
    rawOutput: {
      result: {
        structuredContent,
        _meta: { [TYLINA_MCP_SOURCE_REVISION_META_KEY]: 2 },
        content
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
