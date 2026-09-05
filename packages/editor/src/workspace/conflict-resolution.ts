import type { MutableRefObject } from 'react'

import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import type { EditorState } from '../editor/state'
import { applyWorkspaceFolderRefreshToEditorState } from './workspace-folder-refresh'

export function acceptExternalWorkspaceConflictVersion({
  workspace,
  changedPaths,
  browsingWorkspaceRef,
  editorStateRef,
  setBrowsingWorkspace,
  setWorkspaceFolderPaths,
  replaceEditorState,
  applyExternalEditorRefresh
}: {
  workspace: PersistedWorkspaceRecord
  changedPaths: readonly string[]
  browsingWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  editorStateRef: MutableRefObject<EditorState>
  setBrowsingWorkspace(workspace: PersistedWorkspaceRecord): void
  setWorkspaceFolderPaths(paths: string[]): void
  replaceEditorState(state: EditorState): void
  applyExternalEditorRefresh?: (
    currentState: EditorState,
    refreshedState: EditorState,
    changedPaths: readonly string[] | null
  ) => void
}): void {
  setWorkspaceFolderPaths(workspace.folders ?? [])
  if (browsingWorkspaceRef.current?.rootPath === workspace.rootPath) {
    setBrowsingWorkspace(workspace)
    return
  }

  const currentState = editorStateRef.current
  const refreshedState = applyWorkspaceFolderRefreshToEditorState(
    currentState,
    workspace,
    { changedPaths }
  )
  if (refreshedState === currentState) return
  if (applyExternalEditorRefresh) {
    applyExternalEditorRefresh(currentState, refreshedState, changedPaths)
  } else {
    replaceEditorState(refreshedState)
  }
}
