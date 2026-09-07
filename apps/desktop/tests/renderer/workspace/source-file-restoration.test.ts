import { expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'
import { createInitialLoadingEditorStateFromWorkspace, createSourcePaneState } from '../../../../../packages/editor/src/editor/state'
import { createEditorStateFromPersistedWorkspaceSession, createPersistedWorkspaceSessionFromEditorState } from '../../../../../packages/editor/src/workspace/persistence-model'

for (const mode of ['split', 'document'] as const) test(`restoring ${mode} keeps an auxiliary text file with an empty main document`, () => {
  const workspace = createWorkspaceState({ rootPath: '/drafts/test', mainFilePath: '/drafts/test/main.typ',
    files: { '/drafts/test/main.typ': '', '/drafts/test/notes.txt': 'Notes' } })
  const original = { ...createInitialLoadingEditorStateFromWorkspace(workspace), mode, activeSourceFilePath: '/drafts/test/notes.txt' }
  const session = createPersistedWorkspaceSessionFromEditorState({ state: original, sidebarCollapsed: false, now: 1 })
  const restored = createEditorStateFromPersistedWorkspaceSession(session, { hasDocumentIntelligence: true })
  expect(restored.mode).toBe(mode)
  expect(restored.activeSourceFilePath).toBe('/drafts/test/notes.txt')
  expect(createSourcePaneState(restored).filePath).toBe('/drafts/test/notes.txt')
  expect(restored.documentAnchor).toBeNull()
  expect(restored.workspace.files['/drafts/test/main.typ'].contents).toBe('')
})
