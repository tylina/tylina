import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import {
  createWorkspaceAgentService,
  type CreateWorkspaceAgentRuntime
} from '../../../src/main/workspace-agent/service'
import {
  createWorkspaceAgentServiceFixture as createFixture,
  readWorkspaceAgentEvents as readEvents
} from './service-fixture'

describe('workspace agent prompt context', () => {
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
      readSourceRevision: async () => null,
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
})
