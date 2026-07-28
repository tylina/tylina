import type { RequestPermissionResponse } from '@agentclientprotocol/sdk'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import {
  AcpAuthenticationRequiredError,
  type CodexAcpRuntime,
  type CodexAcpRuntimeCallbacks
} from '../../../src/main/workspace-agent/codex-runtime'
import {
  createWorkspaceAgentService,
  type CreateWorkspaceAgentRuntime
} from '../../../src/main/workspace-agent/service'
import { WORKSPACE_AGENT_CHANNELS } from '../../../src/shared/workspace-agent'

describe('workspace agent service', () => {
  let workspaceRootPath: string

  beforeEach(async () => {
    workspaceRootPath = await mkdtemp(join(tmpdir(), 'tylina-workspace-agent-'))
  })

  test('streams one accepted prompt through a ready ACP session', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    expect(descriptor).toMatchObject({
      workspaceRootPath,
      cwd: workspaceRootPath,
      agentName: 'Codex',
      protocolVersion: 1,
      status: 'ready'
    })

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: '  Improve this paragraph. '
    })
    fixture.callbacks.onUpdate({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: 'Done.' },
      messageId: 'message-1'
    })
    fixture.prompt.resolve('end_turn')
    await Promise.resolve()
    await Promise.resolve()

    expect(fixture.runtime.prompt).toHaveBeenCalledWith([
      { type: 'text', text: 'Improve this paragraph.' }
    ])
    expect(readEvents(fixture.owner)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'user-message',
        text: 'Improve this paragraph.'
      }),
      expect.objectContaining({
        type: 'message-chunk',
        role: 'agent',
        messageId: 'message-1',
        text: 'Done.'
      }),
      expect.objectContaining({
        type: 'session-state',
        status: 'ready',
        stopReason: 'end_turn'
      })
    ]))
  })

  test('passes validated selection attachments without echoing source to events', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Make this clearer.',
      attachments: [{
        kind: 'selection',
        filePath: 'main.typ',
        startLine: 3,
        endLine: 4,
        source: 'Selected source'
      }]
    })

    expect(fixture.runtime.prompt).toHaveBeenCalledWith([
      { type: 'text', text: 'Make this clearer.' },
      {
        type: 'text',
        text: expect.stringContaining('"source":"Selected source"')
      }
    ])
    const userEvent = readEvents(fixture.owner).find(
      (event) => event.type === 'user-message'
    )
    expect(userEvent).toMatchObject({
      type: 'user-message',
      text: 'Make this clearer.',
      attachments: [{
        kind: 'selection',
        filePath: 'main.typ',
        startLine: 3,
        endLine: 4,
        characterCount: 15
      }]
    })
    expect(JSON.stringify(userEvent)).not.toContain('Selected source')
  })

  test('passes verified workspace files and folders as ACP resource links', async () => {
    await writeFile(join(workspaceRootPath, 'main.typ'), '= Attached\n')
    await mkdir(join(workspaceRootPath, 'assets'))
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Review these resources.',
      attachments: [{
        kind: 'workspace-entry',
        path: 'main.typ',
        entryKind: 'file'
      }, {
        kind: 'workspace-entry',
        path: 'assets',
        entryKind: 'folder'
      }]
    })

    expect(fixture.runtime.prompt).toHaveBeenCalledWith([
      { type: 'text', text: 'Review these resources.' },
      expect.objectContaining({
        type: 'resource_link',
        name: 'main.typ',
        title: 'main.typ',
        uri: expect.stringMatching(/^file:/u),
        size: 11
      }),
      expect.objectContaining({
        type: 'resource_link',
        name: 'assets',
        title: 'assets',
        uri: expect.stringMatching(/^file:/u)
      })
    ])
    expect(readEvents(fixture.owner)).toContainEqual(expect.objectContaining({
      type: 'user-message',
      attachments: [{
        kind: 'workspace-entry',
        path: 'main.typ',
        entryKind: 'file'
      }, {
        kind: 'workspace-entry',
        path: 'assets',
        entryKind: 'folder'
      }]
    }))
  })

  test('rejects a missing workspace attachment before starting the turn', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    await expect(fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Read it.',
      attachments: [{
        kind: 'workspace-entry',
        path: 'missing.typ',
        entryKind: 'file'
      }]
    })).rejects.toThrow('missing.typ')

    expect(fixture.runtime.prompt).not.toHaveBeenCalled()
    expect(descriptor.status).toBe('ready')
  })

  test('holds an ACP permission request until the renderer chooses an advertised option', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    const response = fixture.callbacks.requestPermission({
      sessionId: 'acp-session',
      toolCall: {
        toolCallId: 'tool-1',
        title: 'Edit main.typ',
        kind: 'edit'
      },
      options: [{
        optionId: 'allow',
        name: 'Allow once',
        kind: 'allow_once'
      }, {
        optionId: 'reject',
        name: 'Reject',
        kind: 'reject_once'
      }]
    })
    const permissionEvent = readEvents(fixture.owner).find(
      (event) => event.type === 'permission'
    )
    expect(permissionEvent).toMatchObject({
      title: 'Edit main.typ',
      kind: 'edit'
    })

    fixture.service.respondPermission(fixture.owner, {
      sessionId: descriptor.id,
      requestId: permissionEvent?.requestId ?? '',
      optionId: 'allow'
    })

    await expect(response).resolves.toEqual({
      outcome: { outcome: 'selected', optionId: 'allow' }
    })
  })

  test('cancels pending permissions and the active prompt together', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Change the document'
    })
    const response = fixture.callbacks.requestPermission({
      sessionId: 'acp-session',
      toolCall: { toolCallId: 'tool-1', title: 'Run command' },
      options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }]
    })

    await fixture.service.cancel(fixture.owner, { sessionId: descriptor.id })

    expect(fixture.runtime.cancel).toHaveBeenCalledOnce()
    await expect(response).resolves.toEqual({ outcome: { outcome: 'cancelled' } })
  })

  test('keeps an unauthenticated connection alive and starts it after authentication', async () => {
    let requiresAuthentication = true
    const fixture = createFixture({
      startSession: vi.fn(async () => {
        if (requiresAuthentication) throw new AcpAuthenticationRequiredError()
        return { configOptions: [], source: 'none' as const }
      })
    })
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    expect(descriptor.status).toBe('auth-required')

    requiresAuthentication = false
    await fixture.service.authenticate(fixture.owner, {
      sessionId: descriptor.id,
      methodId: 'chatgpt'
    })

    expect(fixture.runtime.authenticate).toHaveBeenCalledWith('chatgpt')
    expect(readEvents(fixture.owner).at(-1)).toMatchObject({
      type: 'session-state',
      status: 'ready'
    })
  })

  test('projects and changes the full capability-driven session configuration', async () => {
    const fixture = createFixture()
    fixture.runtime.startSession.mockResolvedValue({
      source: 'config-options',
      configOptions: [{
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue: 'balanced',
        options: [{
          value: 'balanced',
          name: 'Balanced'
        }, {
          value: 'deep',
          name: 'Deep'
        }]
      }, {
        id: 'fast',
        name: 'Fast mode',
        category: 'model_config',
        type: 'boolean',
        currentValue: false
      }]
    })
    fixture.runtime.setConfigOption.mockResolvedValue({
      source: 'config-options',
      configOptions: [{
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue: 'deep',
        options: [{
          value: 'balanced',
          name: 'Balanced'
        }, {
          value: 'deep',
          name: 'Deep'
        }]
      }]
    })

    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    expect(descriptor.configOptions).toEqual([
      expect.objectContaining({
        id: 'model',
        currentValue: 'balanced'
      }),
      expect.objectContaining({
        id: 'fast',
        currentValue: false
      })
    ])
    await fixture.service.setConfigOption(fixture.owner, {
      sessionId: descriptor.id,
      configId: 'model',
      value: 'deep'
    })

    expect(fixture.runtime.setConfigOption).toHaveBeenCalledWith('model', 'deep')
    expect(readEvents(fixture.owner).at(-1)).toMatchObject({
      type: 'config-options',
      options: [expect.objectContaining({
        id: 'model',
        currentValue: 'deep'
      })]
    })
    await expect(fixture.service.setConfigOption(fixture.owner, {
      sessionId: descriptor.id,
      configId: 'model',
      value: 'unadvertised'
    })).rejects.toThrow('unavailable')
  })

  test('accepts authoritative config updates sent by the agent', async () => {
    const fixture = createFixture()
    fixture.runtime.startSession.mockResolvedValue({
      source: 'config-options',
      configOptions: [{
        id: 'effort',
        name: 'Reasoning',
        category: 'thought_level',
        type: 'select',
        currentValue: 'medium',
        options: [{
          value: 'medium',
          name: 'Medium'
        }, {
          value: 'high',
          name: 'High'
        }]
      }]
    })
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    fixture.callbacks.onUpdate({
      sessionUpdate: 'config_option_update',
      configOptions: [{
        id: 'effort',
        name: 'Reasoning',
        category: 'thought_level',
        type: 'select',
        currentValue: 'high',
        options: [{
          value: 'medium',
          name: 'Medium'
        }, {
          value: 'high',
          name: 'High'
        }]
      }]
    })

    expect(readEvents(fixture.owner).at(-1)).toMatchObject({
      sessionId: descriptor.id,
      type: 'config-options',
      options: [expect.objectContaining({ currentValue: 'high' })]
    })
  })
})

function createFixture({
  startSession = vi.fn<CodexAcpRuntime['startSession']>(async () => ({
    configOptions: [],
    source: 'none' as const
  }))
}: {
  startSession?: ReturnType<typeof vi.fn<CodexAcpRuntime['startSession']>>
} = {}) {
  let callbacks!: CodexAcpRuntimeCallbacks
  const prompt = deferred<'end_turn'>()
  const runtime = {
    agentName: 'Codex',
    protocolVersion: 1,
    authMethods: [{
      id: 'chatgpt',
      name: 'Sign in with ChatGPT',
      description: 'Use an existing ChatGPT account'
    }],
    authenticate: vi.fn(async () => undefined),
    startSession,
    setConfigOption: vi.fn<CodexAcpRuntime['setConfigOption']>(async () => ({
      configOptions: [],
      source: 'none' as const
    })),
    prompt: vi.fn(() => prompt.promise),
    cancel: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined)
  } satisfies CodexAcpRuntime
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
    get callbacks() {
      return callbacks
    },
    service: createWorkspaceAgentService({
      createRuntime,
      homePath: tmpdir()
    })
  }
}

function readEvents(owner: { send: ReturnType<typeof vi.fn> }) {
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
