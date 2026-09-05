// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { WorkspaceAgentSurface } from '../../../../../packages/editor/src/workspace-agent/runtime'
import type {
  WorkspaceHistoryApi,
  WorkspaceHistoryEntry,
  WorkspaceHistoryRecordRequest
} from '@tylina/editor-host/workspace-history'
import {
  createAgentApiFixture,
  flushAgentPromises
} from './runtime-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('workspace Agent edit history runtime', () => {
  test('shows review only after the exact canonical checkpoint is stable', async () => {
    const agent = createAgentApiFixture()
    const baseline = historyEntry('1000-aaaaaaaaaaaa')
    const edited = {
      ...historyEntry('2000-bbbbbbbbbbbb'),
      agentEdits: [{
        agentId: 'bundled-codex',
        agentSessionId: 'acp-1',
        toolCallId: 'tool-1',
        filePath: '/workspace/main.typ'
      }]
    }
    const historyApi: WorkspaceHistoryApi = {
      record: vi.fn()
        .mockResolvedValueOnce(baseline)
        .mockResolvedValueOnce(edited),
      list: vi.fn().mockResolvedValue([]),
      read: vi.fn().mockResolvedValue(null),
      onShow: () => () => undefined
    }
    let snapshot = historySnapshot('= Before\n', 1)
    const getSnapshot = vi.fn(() => snapshot)
    const onShowWorkspaceHistory = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)
    const render = (stable: boolean) => (
      <WorkspaceAgentSurface
        api={agent.api}
        workspaceRootPath="/workspace"
        historyContext={{
          api: historyApi,
          getSnapshot,
          workspaceRootPath: '/workspace',
          sourceRevision: snapshot.sourceRevision,
          stable
        }}
        onShowWorkspaceHistory={onShowWorkspaceHistory}
        isActive
        isVisible
        newConversationRequest={0}
        onStatusChange={vi.fn()}
      />
    )

    await act(async () => {
      root.render(render(true))
      await flushAgentPromises()
    })
    await vi.waitFor(() => expect(agent.api.create).toHaveBeenCalledOnce())
    expect(getSnapshot).not.toHaveBeenCalled()

    await agent.emit({
      type: 'message-chunk',
      role: 'agent',
      messageId: 'answer-1',
      text: 'Streaming response',
      sessionId: 'agent-1',
      sequence: 1
    })
    expect(getSnapshot).not.toHaveBeenCalled()

    await agent.emit({
      type: 'tool-call',
      sessionId: 'agent-1',
      sequence: 2,
      toolCallId: 'tool-1',
      title: 'Edit main.typ',
      kind: 'edit',
      status: 'in_progress',
      locations: [{ path: 'main.typ', line: 1 }]
    })
    expect(getSnapshot).toHaveBeenCalledOnce()
    expect(container.textContent).not.toContain('Review changes')

    snapshot = historySnapshot('= After\n', 2)
    await act(async () => {
      root.render(render(false))
      await flushAgentPromises()
    })
    await agent.emit({
      type: 'tool-call',
      sessionId: 'agent-1',
      sequence: 3,
      toolCallId: 'tool-1',
      title: 'Edit main.typ',
      kind: 'edit',
      status: 'completed',
      locations: [{ path: 'main.typ', line: 1 }]
    })
    expect(container.textContent).not.toContain('Review changes')

    await act(async () => {
      root.render(render(true))
      await flushAgentPromises()
    })
    const review = await vi.waitFor(() => {
      const button = [...container.querySelectorAll('button')].find(
        (candidate) => candidate.textContent === 'Review changes'
      )
      if (!button) throw new Error('review target was not rendered')
      return button
    })
    act(() => review.click())

    expect(onShowWorkspaceHistory).toHaveBeenCalledWith({
      rootPath: '/workspace',
      entryId: edited.id,
      filePath: '/workspace/main.typ'
    })
    expect(historyApi.record).toHaveBeenNthCalledWith(2, {
      ...historySnapshot('= After\n', 2),
      mode: 'checkpoint',
      agentEdit: {
        agentId: 'bundled-codex',
        agentSessionId: 'acp-1',
        toolCallId: 'tool-1',
        filePath: '/workspace/main.typ'
      }
    })
  })

  test('restores a review target with an ACP conversation replay', async () => {
    const agent = createAgentApiFixture()
    const persisted = {
      ...historyEntry('2000-bbbbbbbbbbbb'),
      agentEdits: [{
        agentId: 'bundled-codex',
        agentSessionId: 'stored-session',
        toolCallId: 'tool-restored',
        filePath: '/workspace/main.typ'
      }]
    }
    vi.mocked(agent.api.listSessions).mockResolvedValue({
      sessions: [{
        agentSessionId: 'stored-session',
        title: 'Previous edit',
        updatedAt: '2026-07-29T08:00:00.000Z',
        localSessionId: null
      }],
      nextCursor: null,
      canRestore: true,
      restoresHistory: true,
      canDelete: true
    })
    vi.mocked(agent.api.restoreSession).mockResolvedValue({
      status: 'restored',
      descriptor: {
        id: 'agent-restored',
        agentSessionId: 'stored-session',
        agentId: 'bundled-codex',
        title: 'Previous edit',
        workspaceRootPath: '/workspace',
        cwd: '/workspace',
        agentName: 'Codex',
        protocolVersion: 1,
        status: 'ready',
        disconnected: false,
        reconnectable: false,
        authMethods: [],
        capabilities: {
          listSessions: true,
          loadSession: true,
          resumeSession: true,
          deleteSession: true
        },
        configOptions: [],
        commands: [],
        usage: null,
        restoration: { mode: 'loaded', truncated: false }
      },
      replayEvents: [{
        type: 'tool-call',
        sessionId: 'agent-restored',
        sequence: 1,
        toolCallId: 'tool-restored',
        title: 'Edit main.typ',
        kind: 'edit',
        status: 'completed',
        locations: [{ path: 'main.typ', line: 1 }]
      }]
    })
    const historyApi: WorkspaceHistoryApi = {
      record: vi.fn().mockResolvedValue(null),
      list: vi.fn().mockResolvedValue([persisted]),
      read: vi.fn().mockResolvedValue(null),
      onShow: () => () => undefined
    }
    const snapshot = historySnapshot('= Restored\n', 2)
    const onShowWorkspaceHistory = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    roots.push(root)

    await act(async () => {
      root.render(
        <WorkspaceAgentSurface
          api={agent.api}
          workspaceRootPath="/workspace"
          historyContext={{
            api: historyApi,
            getSnapshot: () => snapshot,
            workspaceRootPath: '/workspace',
            sourceRevision: snapshot.sourceRevision,
            stable: true
          }}
          onShowWorkspaceHistory={onShowWorkspaceHistory}
          isActive
          isVisible
          newConversationRequest={0}
          onStatusChange={vi.fn()}
        />
      )
      await flushAgentPromises()
    })
    await vi.waitFor(() => expect(historyApi.list).toHaveBeenCalledWith(
      '/workspace'
    ))
    act(() => container.querySelector<HTMLButtonElement>(
      '.workspaceAgentIdentity'
    )?.click())
    const previousConversation = await vi.waitFor(() => {
      const button = [...container.querySelectorAll<HTMLButtonElement>(
        '.workspaceAgentRecentSessions > button'
      )].find((candidate) => candidate.textContent?.includes('Previous edit'))
      if (!button) throw new Error('previous ACP conversation was not listed')
      return button
    })
    await act(async () => {
      previousConversation.click()
      await flushAgentPromises()
    })
    expect(agent.api.restoreSession).toHaveBeenCalledWith({
      sourceSessionId: 'agent-1',
      agentSessionId: 'stored-session'
    })

    const review = await vi.waitFor(() => {
      const button = [...container.querySelectorAll('button')].find(
        (candidate) => candidate.textContent === 'Review changes'
      )
      if (!button) throw new Error('persisted review target was not restored')
      return button
    })
    act(() => review.click())

    expect(onShowWorkspaceHistory).toHaveBeenCalledWith({
      rootPath: '/workspace',
      entryId: persisted.id,
      filePath: '/workspace/main.typ'
    })
    expect(historyApi.record).not.toHaveBeenCalled()
  })
})

function historySnapshot(
  contents: string,
  sourceRevision: number
): WorkspaceHistoryRecordRequest {
  return {
    rootPath: '/workspace',
    mainFilePath: '/workspace/main.typ',
    sourceRevision,
    files: { '/workspace/main.typ': contents }
  }
}

function historyEntry(id: string): WorkspaceHistoryEntry {
  return {
    id,
    createdAt: Number.parseInt(id, 10),
    updatedAt: Number.parseInt(id, 10),
    sourceRevision: 1,
    mainFilePath: '/workspace/main.typ',
    contentHash: id[0]!.repeat(64),
    checkpoint: true,
    changes: [{
      path: '/workspace/main.typ',
      kind: 'modified',
      addedLines: 1,
      removedLines: 1
    }]
  }
}
