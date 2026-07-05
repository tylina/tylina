import type { WorkspaceState } from '@tylina/document-intelligence'

import {
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  type EditorState
} from './editor-state'

export interface EditorCompileQueueRequest {
  requestKey: string
  sourceRevision: number
  workspace: WorkspaceState
  baseSourceRevision: number | null
}

export function createEditorCompileQueueRequest(
  state: EditorState
): EditorCompileQueueRequest {
  const workspace = createEditorCompileWorkspace(state)

  return {
    requestKey: createEditorCompileRequestKey(state),
    sourceRevision: workspace.sourceRevision,
    workspace,
    baseSourceRevision:
      state.preview.kind === 'typst' ? state.preview.snapshot.sourceRevision : null
  }
}

export function canApplyEditorCompileResult(
  state: EditorState,
  request: EditorCompileQueueRequest
): boolean {
  return (
    createEditorCompileRequestKey(state) === request.requestKey &&
    createEditorCompileWorkspace(state).sourceRevision === request.sourceRevision
  )
}
