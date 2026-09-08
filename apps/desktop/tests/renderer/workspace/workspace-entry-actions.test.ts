import { expect, test, vi } from 'vitest'
import type { WorkspacePersistenceApi } from '@tylina/editor-host/workspace-persistence'
import { createWorkspaceEntryActions } from '../../../../../packages/editor/src/workspace/workspace-entry-actions'
import { createWorkspaceWriteQueue } from '../../../../../packages/editor/src/workspace/workspace-write-queue'

const request = { rootPath: '/project', currentMainFilePath: '/project/main.typ', parentPath: '/project', name: 'new.typ', kind: 'file' as const }
function fixture(api: Partial<WorkspacePersistenceApi>) {
  const applyRecord = vi.fn(), applyRename = vi.fn(), onIssue = vi.fn()
  const actions = createWorkspaceEntryActions({ api: api as WorkspacePersistenceApi, prepare: async () => true,
    queue: createWorkspaceWriteQueue(), applyRecord, applyRename, onIssue })
  return { ...actions, applyRecord, applyRename, onIssue }
}

test('a missing host receipt is a failed operation, never an applied edit', async () => {
  const actions = fixture({ createWorkspaceEntry: async () => null })
  expect(await actions.handleCreateWorkspaceEntry(request)).toBe(false)
  expect(actions.applyRecord).not.toHaveBeenCalled()
  expect(actions.onIssue).toHaveBeenLastCalledWith('/project', '')
})

test('the host failure is reported and a later operation can still succeed', async () => {
  const record = { rootPath: '/project', mainFilePath: null, activeSourceFilePath: null, files: {}, resources: {} }
  const actions = fixture({ createWorkspaceEntry: vi.fn().mockRejectedValueOnce(new Error('Permission denied')).mockResolvedValueOnce(record) })
  expect(await actions.handleCreateWorkspaceEntry(request)).toBe(false)
  expect(actions.onIssue).toHaveBeenLastCalledWith('/project', 'Permission denied')
  expect(actions.applyRecord).not.toHaveBeenCalled()
  expect(await actions.handleCreateWorkspaceEntry(request)).toBe(true)
  expect(actions.onIssue).toHaveBeenLastCalledWith('/project', null)
  expect(actions.applyRecord).toHaveBeenCalledWith(record)
})

test('missing move and delete receipts cannot alter canonical paths', async () => {
  const actions = fixture({ moveWorkspaceEntry: async () => null, deleteWorkspaceEntry: async () => null })
  expect(await actions.handleMoveWorkspaceEntry({ rootPath: '/project', currentMainFilePath: null,
    path: '/project/new.typ', targetParentPath: '/project/sub' })).toBe(false)
  expect(await actions.handleDeleteWorkspaceEntry({ rootPath: '/project', currentMainFilePath: null, path: '/project/new.typ' })).toBe(false)
  expect(actions.applyRecord).not.toHaveBeenCalled()
  expect(actions.applyRename).not.toHaveBeenCalled()
})
test('canonical directory persistence joins the write queue only after its entry mutation releases it', async () => {
  const queue = createWorkspaceWriteQueue(), events: string[] = []
  const api = { deleteWorkspaceEntry: vi.fn() } as unknown as WorkspacePersistenceApi
  const actions = createWorkspaceEntryActions({ api, prepare: async () => true, queue,
    directoryAction: async () => { events.push('canonical'); return () => queue.run(async () => { events.push('saved'); return true }) },
    applyRecord: vi.fn(), applyRename: vi.fn() })
  expect(await actions.handleDeleteWorkspaceEntry({ rootPath: '/project', path: '/project/folder', currentMainFilePath: null })).toBe(true)
  expect(events).toEqual(['canonical', 'saved'])
  expect(api.deleteWorkspaceEntry).not.toHaveBeenCalled()
})
