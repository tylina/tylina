import { describe, expect, test, vi } from 'vitest'

import {
  WorkspaceAgentEditHistoryCoordinator,
  createWorkspaceAgentToolHistoryKey
} from '../../../../../packages/editor/src/workspace-agent/edit-history'
import type {
  WorkspaceHistoryEntry,
  WorkspaceHistoryRecordRequest
} from '@tylina/editor-host/workspace-history'
import type {
  WorkspaceAgentEvent
} from '@tylina/editor-host/workspace-agent'

describe('workspace Agent edit history', () => {
  test('keeps identical ACP ids isolated by Agent connection', () => {
    expect(createWorkspaceAgentToolHistoryKey(
      'configured-kimi',
      'session-1',
      'tool-1'
    )).not.toBe(createWorkspaceAgentToolHistoryKey(
      'claude-agent',
      'session-1',
      'tool-1'
    ))
  })

  test('associates a completed edit with its exact canonical checkpoint', async () => {
    const entries = [
      entry('1000-aaaaaaaaaaaa', '= Before\n', true),
      {
        ...entry('2000-bbbbbbbbbbbb', '= After\n', true),
        agentEdits: [{
          agentId: 'configured-kimi',
          agentSessionId: 'acp-session',
          toolCallId: 'tool-1',
          filePath: '/workspace/main.typ'
        }]
      }
    ]
    const record = vi.fn()
      .mockResolvedValueOnce(entries[0])
      .mockResolvedValueOnce(entries[1])
    const onReviewTarget = vi.fn()
    const coordinator = new WorkspaceAgentEditHistoryCoordinator({
      record,
      onReviewTarget
    })

    coordinator.updateWorkspaceSnapshot(snapshot('= Before\n', 1), true)
    coordinator.handleEvent(toolEvent({
      status: 'in_progress',
      sequence: 1
    }), '/workspace', 'configured-kimi', 'acp-session')
    coordinator.updateWorkspaceSnapshot(snapshot('= After\n', 2), false)
    coordinator.handleEvent(toolEvent({
      status: 'completed',
      sequence: 2
    }), '/workspace', 'configured-kimi', 'acp-session')
    expect(onReviewTarget).not.toHaveBeenCalled()

    coordinator.updateWorkspaceSnapshot(snapshot('= After\n', 2), true)
    await flushPromises()

    expect(record).toHaveBeenNthCalledWith(1, {
      ...snapshot('= Before\n', 1),
      mode: 'checkpoint'
    })
    expect(record).toHaveBeenNthCalledWith(2, {
      ...snapshot('= After\n', 2),
      mode: 'checkpoint',
      agentEdit: {
        agentId: 'configured-kimi',
        agentSessionId: 'acp-session',
        toolCallId: 'tool-1',
        filePath: '/workspace/main.typ'
      }
    })
    expect(onReviewTarget).toHaveBeenCalledWith(
      createWorkspaceAgentToolHistoryKey(
        'configured-kimi',
        'acp-session',
        'tool-1'
      ),
      {
        rootPath: '/workspace',
        entryId: '2000-bbbbbbbbbbbb',
        filePath: '/workspace/main.typ'
      }
    )
  })

  test('freezes successive edits separately while checkpoint writes are pending', async () => {
    let release!: () => void
    const waiting = new Promise<void>((resolve) => { release = resolve })
    const record = vi.fn(async (request: WorkspaceHistoryRecordRequest) => {
      await waiting
      return { ...entry(`version-${request.sourceRevision}`, request.files['/workspace/main.typ']!, true),
        ...(request.agentEdit ? { agentEdits: [request.agentEdit] } : {}) }
    })
    const onReviewTarget = vi.fn()
    const coordinator = new WorkspaceAgentEditHistoryCoordinator({ record, onReviewTarget })
    coordinator.updateWorkspaceSnapshot(snapshot('Original', 0), true)
    for (const [index, text] of ['First', 'Second'].entries()) {
      coordinator.handleEvent(toolEvent({ toolCallId: `edit-${index}`, status: 'in_progress', sequence: index * 2 }),
        '/workspace', 'agent', 'session')
      coordinator.updateWorkspaceSnapshot(snapshot(text, index + 1), true)
      coordinator.handleEvent(toolEvent({ toolCallId: `edit-${index}`, status: 'completed', sequence: index * 2 + 1 }),
        '/workspace', 'agent', 'session')
    }
    release()
    await flushPromises()
    await vi.waitFor(() => expect(onReviewTarget).toHaveBeenCalledTimes(2))
    expect(record.mock.calls.filter(([request]) => request.agentEdit).map(([request]) => request.files['/workspace/main.typ']))
      .toEqual(['First', 'Second'])
    coordinator.dispose()
  })

  test('opens the exact History version for a multi-file edit', async () => {
    const baseline = snapshot('= Before\n', 1)
    baseline.files['/workspace/notes.typ'] = '= Notes before\n'
    const final = snapshot('= After\n', 2)
    final.files['/workspace/notes.typ'] = '= Notes after\n'
    const recorded = {
      ...entry('2000-bbbbbbbbbbbb', '= After\n', true),
      changes: [{
        path: '/workspace/main.typ',
        kind: 'modified' as const,
        addedLines: 1,
        removedLines: 1
      }, {
        path: '/workspace/notes.typ',
        kind: 'modified' as const,
        addedLines: 1,
        removedLines: 1
      }],
      agentEdits: [{
        agentId: 'bundled-codex',
        agentSessionId: 'acp-session',
        toolCallId: 'tool-1',
        filePath: '/workspace/notes.typ'
      }]
    }
    const onReviewTarget = vi.fn()
    const coordinator = new WorkspaceAgentEditHistoryCoordinator({
      record: vi.fn()
        .mockResolvedValueOnce(entry('1000-aaaaaaaaaaaa', '', true))
        .mockResolvedValueOnce(recorded),
      onReviewTarget
    })
    const event = toolEvent({
      status: 'in_progress',
      sequence: 1
    })
    event.locations = [
      { path: 'notes.typ', line: 1 },
      { path: 'main.typ', line: 1 }
    ]

    coordinator.updateWorkspaceSnapshot(baseline, true)
    coordinator.handleEvent(
      event,
      '/workspace',
      'bundled-codex',
      'acp-session'
    )
    coordinator.updateWorkspaceSnapshot(final, true)
    coordinator.handleEvent(
      { ...event, status: 'completed', sequence: 2 },
      '/workspace',
      'bundled-codex',
      'acp-session'
    )
    await flushPromises()

    expect(onReviewTarget).toHaveBeenCalledWith(
      createWorkspaceAgentToolHistoryKey(
        'bundled-codex',
        'acp-session',
        'tool-1'
      ),
      {
        rootPath: '/workspace',
        entryId: recorded.id,
        filePath: '/workspace/notes.typ'
      }
    )
  })

  test('does not guess when the start event, changed location, or exclusivity is missing', async () => {
    const record = vi.fn().mockResolvedValue(
      entry('1000-aaaaaaaaaaaa', '= Snapshot\n', true)
    )
    const onReviewTarget = vi.fn()
    const coordinator = new WorkspaceAgentEditHistoryCoordinator({
      record,
      onReviewTarget,
      scheduleExpiry: () => () => undefined
    })

    coordinator.updateWorkspaceSnapshot(snapshot('= Before\n', 1), true)
    coordinator.handleEvent(toolEvent({
      status: 'completed',
      sequence: 1
    }), '/workspace', 'bundled-codex', 'acp-session')
    coordinator.updateWorkspaceSnapshot(snapshot('= After\n', 2), true)
    await flushPromises()
    expect(record).not.toHaveBeenCalled()

    coordinator.updateWorkspaceSnapshot(snapshot('= Before overlap\n', 3), true)
    coordinator.handleEvent(toolEvent({
      toolCallId: 'tool-a',
      status: 'in_progress',
      sequence: 2
    }), '/workspace', 'bundled-codex', 'acp-session')
    coordinator.handleEvent(toolEvent({
      toolCallId: 'tool-b',
      status: 'in_progress',
      sequence: 3
    }), '/workspace', 'bundled-codex', 'acp-session')
    coordinator.updateWorkspaceSnapshot(snapshot('= Overlapping edit\n', 4), true)
    coordinator.handleEvent(toolEvent({
      toolCallId: 'tool-a',
      status: 'completed',
      sequence: 4
    }), '/workspace', 'bundled-codex', 'acp-session')
    coordinator.handleEvent(toolEvent({
      toolCallId: 'tool-b',
      status: 'completed',
      sequence: 5
    }), '/workspace', 'bundled-codex', 'acp-session')
    await flushPromises()
    expect(onReviewTarget).not.toHaveBeenCalled()
  })

  test('rejects a canonical change outside the tool-reported file', async () => {
    const record = vi.fn()
      .mockResolvedValueOnce(entry('1000-aaaaaaaaaaaa', '= Before\n', true))
      .mockResolvedValueOnce({
        ...entry('2000-bbbbbbbbbbbb', '= After\n', true),
        agentEdits: [{
          agentId: 'bundled-codex',
          agentSessionId: 'acp-session',
          toolCallId: 'tool-1',
          filePath: '/workspace/main.typ'
        }],
        changes: [{
          path: '/workspace/other.typ',
          kind: 'modified',
          addedLines: 1,
          removedLines: 1
        }]
      })
    const onReviewTarget = vi.fn()
    const coordinator = new WorkspaceAgentEditHistoryCoordinator({
      record,
      onReviewTarget
    })

    coordinator.updateWorkspaceSnapshot(snapshot('= Before\n', 1), true)
    coordinator.handleEvent(toolEvent({
      status: 'in_progress',
      sequence: 1
    }), '/workspace', 'bundled-codex', 'acp-session')
    coordinator.updateWorkspaceSnapshot(snapshot('= After\n', 2), true)
    coordinator.handleEvent(toolEvent({
      status: 'completed',
      sequence: 2
    }), '/workspace', 'bundled-codex', 'acp-session')
    await flushPromises()

    expect(onReviewTarget).not.toHaveBeenCalled()
  })
})

function snapshot(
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

function entry(
  id: string,
  _contents: string,
  checkpoint: boolean
): WorkspaceHistoryEntry {
  return {
    id,
    createdAt: Number.parseInt(id, 10),
    updatedAt: Number.parseInt(id, 10),
    sourceRevision: 1,
    mainFilePath: '/workspace/main.typ',
    contentHash: id[0]!.repeat(64),
    changes: [{
      path: '/workspace/main.typ',
      kind: 'modified',
      addedLines: 1,
      removedLines: 1
    }],
    ...(checkpoint ? { checkpoint: true } : {})
  }
}

function toolEvent({
  toolCallId = 'tool-1',
  status,
  sequence
}: {
  toolCallId?: string
  status: 'in_progress' | 'completed'
  sequence: number
}): Extract<WorkspaceAgentEvent, { type: 'tool-call' }> {
  return {
    type: 'tool-call',
    sessionId: 'agent-1',
    sequence,
    toolCallId,
    title: 'Edit main.typ',
    kind: 'edit',
    status,
    locations: [{ path: 'main.typ', line: 1 }]
  }
}

async function flushPromises(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}
