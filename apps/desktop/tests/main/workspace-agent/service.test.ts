import type { RequestPermissionResponse } from '@agentclientprotocol/sdk'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import {
  AcpAuthenticationRequiredError,
  type AcpRuntime,
  type AcpRuntimeCallbacks
} from '../../../src/main/workspace-agent/acp-runtime'
import {
  createWorkspaceAgentService,
  type CreateWorkspaceAgentRuntime
} from '../../../src/main/workspace-agent/service'
import { WORKSPACE_AGENT_CHANNELS } from '@tylina/editor-host/workspace-agent'

describe('workspace agent service', () => {
  let workspaceRootPath: string

  beforeEach(async () => {
    workspaceRootPath = await mkdtemp(join(tmpdir(), 'tylina-workspace-agent-'))
  })

  test('requires an explicit Agent when the catalog has no default', async () => {
    const createRuntime = vi.fn<CreateWorkspaceAgentRuntime>()
    const service = createWorkspaceAgentService({
      createRuntime,
      defaultAgentId: null,
      listAgents: async () => ({ defaultAgentId: null, agents: [] }),
      homePath: tmpdir()
    })

    await expect(service.create({
      id: 18,
      isDestroyed: () => false,
      send: () => undefined,
      once: () => undefined
    }, { workspaceRootPath })).rejects.toThrow('agent selection is invalid')
    expect(createRuntime).not.toHaveBeenCalled()
  })

  test('streams one accepted prompt through a ready ACP session', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    expect(descriptor).toMatchObject({
      agentSessionId: 'acp-session',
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

  test('keeps the same session ready after a prompt transport failure', async () => {
    const fixture = createFixture()
    fixture.runtime.prompt
      .mockRejectedValueOnce(new Error(
        'Streaming response failed: [503] The request queue is full.'
      ))
      .mockResolvedValueOnce('end_turn')
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Try this once.'
    })
    await vi.waitFor(() => expect(readEvents(fixture.owner).at(-1))
      .toMatchObject({
        type: 'session-state',
        status: 'ready',
        error: 'Streaming response failed: [503] The request queue is full.',
        disconnected: false,
        reconnectable: false,
        promptRetryable: true
      }))

    await expect(fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Try this once.'
    })).resolves.toBeUndefined()
    expect(fixture.runtime.prompt).toHaveBeenCalledTimes(2)
  })

  test('passes one validated workspace main file to every session runtime', async () => {
    const fixture = createFixture()
    await fixture.service.create(fixture.owner, {
      workspaceRootPath,
      mainFileRelativePath: 'chapters/paper.typ'
    })

    expect(fixture.createRuntime).toHaveBeenCalledWith(
      expect.objectContaining({
        cwd: workspaceRootPath,
        mainFilePath: join(workspaceRootPath, 'chapters', 'paper.typ')
      })
    )

    await expect(fixture.service.create(fixture.owner, {
      workspaceRootPath,
      mainFileRelativePath: '../outside.typ'
    })).rejects.toThrow('main file path is invalid')
    expect(fixture.createRuntime).toHaveBeenCalledOnce()
  })

  test('projects native Draft tool locations onto the session workspace', async () => {
    const draftsDirPath = await mkdtemp(join(tmpdir(), 'tylina-agent-drafts-'))
    const fixture = createFixture({ draftsDirPath })
    const workspaceRootPath = '/drafts/draft-1'
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    fixture.callbacks.onUpdate({
      sessionUpdate: 'tool_call',
      toolCallId: 'edit-main',
      title: 'Editing files',
      kind: 'edit',
      status: 'in_progress',
      locations: [{
        path: join(descriptor.cwd, 'main.typ'),
        line: 1
      }]
    })

    expect(readEvents(fixture.owner)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'tool-call',
        toolCallId: 'edit-main',
        locations: [{
          path: '/drafts/draft-1/main.typ',
          line: 1
        }]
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
        annotations: { audience: ['assistant'] },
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

  test('passes a validated insertion point without echoing its source anchors', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Continue here.',
      attachments: [{
        kind: 'insertion-point',
        filePath: 'main.typ',
        line: 8,
        column: 1,
        sourceBefore: '= Before\n',
        sourceAfter: '\n= After'
      }]
    })

    expect(fixture.runtime.prompt).toHaveBeenCalledWith([
      { type: 'text', text: 'Continue here.' },
      {
        type: 'text',
        annotations: { audience: ['assistant'] },
        text: expect.stringContaining('"kind":"insertion-point"')
      }
    ])
    expect(fixture.runtime.prompt).toHaveBeenCalledWith([
      { type: 'text', text: 'Continue here.' },
      {
        type: 'text',
        annotations: { audience: ['assistant'] },
        text: expect.stringContaining('"line":8')
      }
    ])
    const userEvent = readEvents(fixture.owner).find(
      (event) => event.type === 'user-message'
    )
    expect(userEvent).toMatchObject({
      type: 'user-message',
      attachments: [{
        kind: 'insertion-point',
        filePath: 'main.typ',
        line: 8,
        column: 1
      }]
    })
    expect(JSON.stringify(userEvent)).not.toContain('Before')
    expect(JSON.stringify(userEvent)).not.toContain('After')
  })

  test('passes a validated semantic node without echoing its source snapshot', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    const attachment = {
      kind: 'semantic-node' as const,
      filePath: 'main.typ',
      nodeId: 'main.typ:42:table',
      nodeKind: 'table' as const,
      sourceRevision: 9,
      startLine: 12,
      endLine: 18,
      preview: 'Results table',
      source: '#table(columns: 2)[A][B]'
    }

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Improve this table.',
      attachments: [attachment]
    })

    expect(fixture.runtime.prompt).toHaveBeenCalledWith([
      { type: 'text', text: 'Improve this table.' },
      {
        type: 'text',
        annotations: { audience: ['assistant'] },
        text: expect.stringContaining('"nodeKind":"table"')
      }
    ])
    expect(fixture.runtime.prompt).toHaveBeenCalledWith([
      { type: 'text', text: 'Improve this table.' },
      {
        type: 'text',
        annotations: { audience: ['assistant'] },
        text: expect.stringContaining('"source":"#table(columns: 2)[A][B]"')
      }
    ])
    const userEvent = readEvents(fixture.owner).find(
      (event) => event.type === 'user-message'
    )
    expect(userEvent).toMatchObject({
      type: 'user-message',
      attachments: [{
        kind: 'semantic-node',
        filePath: 'main.typ',
        nodeId: 'main.typ:42:table',
        nodeKind: 'table',
        sourceRevision: 9,
        startLine: 12,
        endLine: 18,
        characterCount: attachment.source.length
      }]
    })
    expect(JSON.stringify(userEvent)).not.toContain(attachment.source)
  })

  test('sends one validated built-in Skill as compact assistant routing', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Keep the current visual style.',
      skill: {
        id: 'complex-slides',
        target: 'document'
      }
    })

    expect(fixture.runtime.prompt).toHaveBeenCalledWith([
      {
        type: 'text',
        text: 'Keep the current visual style.'
      },
      {
        type: 'text',
        annotations: { audience: ['assistant'], priority: 0.8 },
        text: expect.stringContaining('explicitly selected')
      }
    ])
    expect(readEvents(fixture.owner)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'user-message',
        text: 'Keep the current visual style.',
        skill: {
          id: 'complex-slides',
          target: 'document'
        }
      })
    ]))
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
        return {
          sessionId: 'acp-session',
          restoration: 'new' as const,
          configOptions: [],
          source: 'none' as const
        }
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
      sessionId: 'acp-session',
      restoration: 'new',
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
      sessionId: 'acp-session',
      restoration: 'new',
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

  test('keeps the latest authoritative command snapshot in descriptor and events', async () => {
    const fixture = createFixture()
    fixture.runtime.startSession.mockImplementation(async () => {
      fixture.callbacks.onUpdate({
        sessionUpdate: 'available_commands_update',
        availableCommands: [{
          name: 'review',
          description: 'Review the current document.',
          input: { hint: 'optional instructions' }
        }]
      })
      return {
        sessionId: 'acp-session',
        restoration: 'new',
        source: 'none',
        configOptions: []
      }
    })

    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    expect(descriptor.commands).toEqual([{
      name: 'review',
      description: 'Review the current document.',
      inputHint: 'optional instructions'
    }])

    fixture.callbacks.onUpdate({
      sessionUpdate: 'available_commands_update',
      availableCommands: [{
        name: 'status',
        description: 'Show session status.',
        input: null
      }]
    })
    expect(readEvents(fixture.owner).at(-1)).toMatchObject({
      type: 'commands',
      commands: [{
        name: 'status',
        description: 'Show session status.',
        inputHint: null
      }]
    })
  })

  test('keeps session usage reported while the session is starting', async () => {
    const fixture = createFixture()
    fixture.runtime.startSession.mockImplementation(async () => {
      fixture.callbacks.onUpdate({
        sessionUpdate: 'usage_update',
        used: 53_000,
        size: 200_000,
        cost: { amount: 0.045, currency: 'USD' }
      })
      return {
        sessionId: 'acp-session',
        restoration: 'new',
        source: 'none',
        configOptions: []
      }
    })

    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    expect(descriptor.usage).toEqual({
      used: 53_000,
      size: 200_000,
      cost: { amount: 0.045, currency: 'USD' }
    })

    fixture.callbacks.onUpdate({
      sessionUpdate: 'usage_update',
      used: 81_000,
      size: 200_000,
      cost: null
    })
    expect(readEvents(fixture.owner).at(-1)).toMatchObject({
      type: 'usage',
      usage: {
        used: 81_000,
        size: 200_000,
        cost: null
      }
    })
  })

  test('lists only validated sessions from the current ACP workspace', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    fixture.runtime.listSessions.mockResolvedValue({
      sessions: [{
        sessionId: 'acp-session',
        cwd: workspaceRootPath,
        title: 'Current conversation',
        updatedAt: '2026-07-29T08:00:00.000Z'
      }, {
        sessionId: 'stored-session',
        cwd: workspaceRootPath,
        title: '  Review the report  ',
        updatedAt: '2026-07-28T08:00:00.000Z'
      }, {
        sessionId: 'other-workspace',
        cwd: join(workspaceRootPath, 'other'),
        title: 'Do not expose'
      }],
      nextCursor: 'next-page'
    })

    const response = await fixture.service.listSessions(fixture.owner, {
      sessionId: descriptor.id
    })

    expect(fixture.runtime.listSessions).toHaveBeenCalledWith(
      workspaceRootPath,
      undefined
    )
    expect(response).toEqual({
      sessions: [{
        agentSessionId: 'acp-session',
        title: 'Current conversation',
        updatedAt: '2026-07-29T08:00:00.000Z',
        localSessionId: descriptor.id
      }, {
        agentSessionId: 'stored-session',
        title: 'Review the report',
        updatedAt: '2026-07-28T08:00:00.000Z',
        localSessionId: null
      }],
      nextCursor: 'next-page',
      canRestore: true,
      restoresHistory: true,
      canDelete: true
    })
  })

  test('deletes only a listed, closed ACP session', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    fixture.runtime.listSessions.mockResolvedValue({
      sessions: [{
        sessionId: 'stored-session',
        cwd: workspaceRootPath,
        title: 'Old conversation'
      }],
      nextCursor: null
    })
    await fixture.service.listSessions(fixture.owner, {
      sessionId: descriptor.id
    })

    await fixture.service.deleteSession(fixture.owner, {
      sourceSessionId: descriptor.id,
      agentSessionId: 'stored-session'
    })

    expect(fixture.runtime.deleteSession).toHaveBeenCalledWith('stored-session')
    await expect(fixture.service.deleteSession(fixture.owner, {
      sourceSessionId: descriptor.id,
      agentSessionId: 'stored-session'
    })).rejects.toThrow('current list')
  })

  test('requires an open ACP session to be closed before deletion', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    fixture.runtime.listSessions.mockResolvedValue({
      sessions: [{
        sessionId: 'acp-session',
        cwd: workspaceRootPath,
        title: 'Current conversation'
      }],
      nextCursor: null
    })
    await fixture.service.listSessions(fixture.owner, {
      sessionId: descriptor.id
    })

    await expect(fixture.service.deleteSession(fixture.owner, {
      sourceSessionId: descriptor.id,
      agentSessionId: 'acp-session'
    })).rejects.toThrow('Close the conversation')
    expect(fixture.runtime.deleteSession).not.toHaveBeenCalled()
  })

  test('restores a listed ACP session with bounded history replay', async () => {
    const fixture = createFixture()
    const source = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    fixture.runtime.listSessions.mockResolvedValue({
      sessions: [{
        sessionId: 'stored-session',
        cwd: workspaceRootPath,
        title: 'Previous work'
      }],
      nextCursor: null
    })
    await fixture.service.listSessions(fixture.owner, {
      sessionId: source.id
    })
    fixture.runtime.restoreSession.mockImplementation(async (sessionId) => {
      fixture.callbacks.onUpdate({
        sessionUpdate: 'user_message_chunk',
        messageId: 'user-1',
        content: { type: 'text', text: 'Review the introduction.' }
      })
      fixture.callbacks.onUpdate({
        sessionUpdate: 'agent_message_chunk',
        messageId: 'agent-1',
        content: { type: 'text', text: 'The introduction is clear.' }
      })
      fixture.callbacks.onUpdate({
        sessionUpdate: 'session_info_update',
        title: 'Previous work'
      })
      return {
        sessionId,
        restoration: 'loaded',
        configOptions: [],
        source: 'none'
      }
    })

    const response = await fixture.service.restoreSession(fixture.owner, {
      sourceSessionId: source.id,
      agentSessionId: 'stored-session'
    })

    expect(response).toMatchObject({
      status: 'restored',
      descriptor: {
        agentSessionId: 'stored-session',
        title: 'Previous work',
        restoration: { mode: 'loaded', truncated: false }
      },
      replayEvents: [
        expect.objectContaining({
          type: 'message-chunk',
          role: 'user',
          text: 'Review the introduction.'
        }),
        expect.objectContaining({
          type: 'message-chunk',
          role: 'agent',
          text: 'The introduction is clear.'
        }),
        expect.objectContaining({
          type: 'session-info',
          title: 'Previous work'
        }),
        expect.objectContaining({
          type: 'session-state',
          status: 'ready'
        }),
        expect.objectContaining({
          type: 'session-restoration',
          restoration: { mode: 'loaded', truncated: false }
        })
      ]
    })
    expect(fixture.runtime.restoreSession).toHaveBeenCalledWith(
      'stored-session',
      workspaceRootPath
    )
  })

  test('does not duplicate the live user prompt from the ACP echo stream', async () => {
    const fixture = createFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    fixture.runtime.prompt.mockImplementation(async () => {
      fixture.callbacks.onUpdate({
        sessionUpdate: 'user_message_chunk',
        messageId: 'echo-1',
        content: {
          type: 'text',
          text: 'Internal context that must not become another user bubble.'
        }
      })
      return 'end_turn'
    })

    await fixture.service.prompt(fixture.owner, {
      sessionId: descriptor.id,
      prompt: 'Add one paragraph.'
    })
    await vi.waitFor(() => expect(fixture.runtime.prompt).toHaveBeenCalledOnce())

    const events = readEvents(fixture.owner)
    expect(events.filter((event) => event.type === 'user-message'))
      .toHaveLength(1)
    expect(events.filter((event) =>
      event.type === 'message-chunk' && event.role === 'user'
    )).toHaveLength(0)
  })

  test('rejects restore requests that were not returned by session list', async () => {
    const fixture = createFixture()
    const source = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    await expect(fixture.service.restoreSession(fixture.owner, {
      sourceSessionId: source.id,
      agentSessionId: 'unlisted-session'
    })).rejects.toThrow('current list')

    expect(fixture.runtime.restoreSession).not.toHaveBeenCalled()
  })

  test('reconnects an unexpectedly exited ACP session in place without replaying history', async () => {
    const fixture = createReconnectFixture()
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    fixture.callbacks[0]?.onUpdate({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: 'Existing response' },
      messageId: 'message-1'
    })

    fixture.callbacks[0]?.onUnexpectedExit('Agent process exited')

    expect(readEvents(fixture.owner).at(-1)).toMatchObject({
      type: 'session-state',
      status: 'error',
      error: 'Agent process exited',
      disconnected: true,
      reconnectable: true
    })

    const reconnected = await fixture.service.reconnect(fixture.owner, {
      sessionId: descriptor.id
    })

    expect(reconnected).toMatchObject({
      id: descriptor.id,
      status: 'ready',
      disconnected: false,
      reconnectable: false
    })
    expect(fixture.runtimes[1]?.resumeSession).toHaveBeenCalledWith(
      'acp-session',
      workspaceRootPath
    )
    expect(fixture.runtimes[1]?.restoreSession).not.toHaveBeenCalled()
    expect(readEvents(fixture.owner)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'message-chunk',
        text: 'Existing response'
      }),
      expect.objectContaining({
        type: 'session-state',
        status: 'connecting'
      }),
      expect.objectContaining({
        type: 'session-state',
        status: 'ready',
        disconnected: false
      })
    ]))

    const eventCount = readEvents(fixture.owner).length
    fixture.callbacks[0]?.onUpdate({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: 'Stale response' },
      messageId: 'stale-message'
    })
    fixture.callbacks[0]?.onUnexpectedExit('Stale runtime exited')
    expect(readEvents(fixture.owner)).toHaveLength(eventCount)
  })

  test('keeps a disconnected session retryable after a failed resume', async () => {
    const fixture = createReconnectFixture({
      resumeErrors: [new Error('Temporary resume failure'), null]
    })
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })
    fixture.callbacks[0]?.onUnexpectedExit('Agent process exited')

    await expect(fixture.service.reconnect(fixture.owner, {
      sessionId: descriptor.id
    })).rejects.toThrow('Temporary resume failure')
    expect(readEvents(fixture.owner).at(-1)).toMatchObject({
      type: 'session-state',
      status: 'error',
      disconnected: true,
      reconnectable: true
    })

    await expect(fixture.service.reconnect(fixture.owner, {
      sessionId: descriptor.id
    })).resolves.toMatchObject({
      id: descriptor.id,
      status: 'ready'
    })
    expect(fixture.runtimes[2]?.resumeSession).toHaveBeenCalledOnce()
  })

  test('does not offer reconnect when the Agent cannot resume sessions', async () => {
    const fixture = createReconnectFixture({ canResume: false })
    const descriptor = await fixture.service.create(fixture.owner, {
      workspaceRootPath
    })

    fixture.callbacks[0]?.onUnexpectedExit('Agent process exited')

    expect(readEvents(fixture.owner).at(-1)).toMatchObject({
      type: 'session-state',
      status: 'error',
      disconnected: true,
      reconnectable: false
    })
    await expect(fixture.service.reconnect(fixture.owner, {
      sessionId: descriptor.id
    })).rejects.toThrow('cannot be reconnected')
    expect(fixture.createRuntime).toHaveBeenCalledOnce()
  })
})

function createFixture({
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
    restoreSession: vi.fn<AcpRuntime['restoreSession']>(
      async (sessionId) => ({
        sessionId,
        restoration: 'loaded',
        configOptions: [],
        source: 'none' as const
      })
    ),
    resumeSession: vi.fn<AcpRuntime['resumeSession']>(
      async (sessionId) => ({
        sessionId,
        restoration: 'resumed',
        configOptions: [],
        source: 'none' as const
      })
    ),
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

function createReconnectFixture({
  canResume = true,
  resumeErrors = []
}: {
  canResume?: boolean
  resumeErrors?: Array<Error | null>
} = {}) {
  const callbacks: AcpRuntimeCallbacks[] = []
  const runtimes: Array<ReturnType<typeof createReconnectRuntime>> = []
  const createRuntime: CreateWorkspaceAgentRuntime = vi.fn(async (options) => {
    callbacks.push(options.callbacks)
    const reconnectIndex = callbacks.length - 2
    const runtime = createReconnectRuntime({
      canResume,
      resumeError: reconnectIndex >= 0
        ? resumeErrors[reconnectIndex] ?? null
        : null
    })
    runtimes.push(runtime)
    return runtime
  })
  const owner = {
    id: 17,
    isDestroyed: vi.fn(() => false),
    send: vi.fn(),
    once: vi.fn()
  }
  return {
    callbacks,
    createRuntime,
    owner,
    runtimes,
    service: createWorkspaceAgentService({
      createRuntime,
      defaultAgentId: 'bundled-codex',
      listAgents: async () => ({
        defaultAgentId: 'bundled-codex',
        agents: []
      }),
      homePath: tmpdir()
    })
  }
}

function createReconnectRuntime({
  canResume,
  resumeError
}: {
  canResume: boolean
  resumeError: Error | null
}) {
  return {
    agentName: 'Codex',
    protocolVersion: 1,
    authMethods: [],
    sessionCapabilities: {
      listSessions: true,
      loadSession: true,
      resumeSession: canResume,
      deleteSession: true
    },
    authenticate: vi.fn(async () => undefined),
    startSession: vi.fn<AcpRuntime['startSession']>(async () => ({
      sessionId: 'acp-session',
      restoration: 'new',
      configOptions: [],
      source: 'none'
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
    resumeSession: vi.fn<AcpRuntime['resumeSession']>(async (sessionId) => {
      if (resumeError) throw resumeError
      return {
        sessionId,
        restoration: 'resumed',
        configOptions: [],
        source: 'none'
      }
    }),
    deleteSession: vi.fn<AcpRuntime['deleteSession']>(async () => undefined),
    setConfigOption: vi.fn<AcpRuntime['setConfigOption']>(async () => ({
      configOptions: [],
      source: 'none'
    })),
    prompt: vi.fn<AcpRuntime['prompt']>(async () => 'end_turn'),
    cancel: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined)
  } satisfies AcpRuntime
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
