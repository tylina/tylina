import type { WorkspaceState } from '@tylina/document-intelligence'

import {
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  type EditorState
} from '../editor/state'

export interface EditorCompileQueueRequest {
  requestKey: string
  queueKey: string
  sourceRevision: number
  workspace: WorkspaceState
  baseSourceRevision: number | null
}

export interface EditorCompileQueueRequestOptions {
  forceFullRender?: boolean
}

export function createEditorCompileQueueRequest(
  state: EditorState,
  options: EditorCompileQueueRequestOptions = {}
): EditorCompileQueueRequest {
  const workspace = createEditorCompileWorkspace(state)
  const requestKey = createEditorCompileRequestKey(state)
  const baseSourceRevision =
    options.forceFullRender || state.preview.kind !== 'typst'
      ? null
      : state.preview.snapshot.sourceRevision

  return {
    requestKey,
    queueKey: `${requestKey}:base:${baseSourceRevision ?? 'full'}`,
    sourceRevision: workspace.sourceRevision,
    workspace,
    baseSourceRevision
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
