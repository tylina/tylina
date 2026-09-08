import { expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createInitialEditorStateFromWorkspace } from '../../../../../packages/editor/src/editor/state'
import { createPersistedRecentEntryId, createPersistedWorkspaceSessionFromEditorState,
  createWorkspaceSessionSaveRequest } from '../../../../../packages/editor/src/workspace/persistence-model'

test('renaming a Draft main preserves its single recent identity and user title', () => {
  const rootPath = '/drafts/identity', oldMain = `${rootPath}/main.typ`, newMain = `${rootPath}/chapters/paper.typ`
  const entry = { kind: 'untitled' as const, rootPath, mainFilePath: oldMain, label: 'My paper', updatedAt: 1 }
  const state = createInitialEditorStateFromWorkspace(createWorkspaceState({ rootPath, mainFilePath: newMain,
    files: { [newMain]: '= My paper' } }))
  const session = createPersistedWorkspaceSessionFromEditorState({ state, sidebarCollapsed: false, recentEntries: [entry], now: 2 })
  expect(session.recentEntries).toHaveLength(1)
  expect(session.recentEntries[0]).toMatchObject({ rootPath, mainFilePath: newMain, label: 'My paper' })
  expect(createWorkspaceSessionSaveRequest(session).currentWorkspace.entry).toMatchObject({ mainFilePath: newMain, label: 'My paper' })
  expect(createPersistedRecentEntryId(entry)).toBe(createPersistedRecentEntryId({ ...entry, mainFilePath: newMain }))
  expect(createPersistedRecentEntryId(entry)).toBe(createPersistedRecentEntryId({ ...entry, mainFilePath: null }))
})
