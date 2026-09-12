import { compilerFeaturesKey, type WorkspaceState } from '@tylina/document-intelligence'

import {
  createDocumentAnchorFrameProbe,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  type DocumentAnchorFrameInput,
  type EditorState
} from '../editor/state'

export interface EditorCompileQueueRequest {
  requestKey: string
  queueKey: string
  sourceRevision: number
  workspace: WorkspaceState
  baseSourceRevision: number | null
  documentAnchorFrameProbe?: DocumentAnchorFrameInput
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
  const documentAnchorFrameProbe = createDocumentAnchorFrameProbe(state, {
    requestKey,
    sourceRevision: workspace.sourceRevision
  })

  return {
    requestKey,
    queueKey: `${requestKey}:base:${baseSourceRevision ?? 'full'}`,
    sourceRevision: workspace.sourceRevision,
    workspace,
    baseSourceRevision,
    ...(documentAnchorFrameProbe ? { documentAnchorFrameProbe } : {})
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

export function canMergeEditorIncrementalFrame(
  state: EditorState,
  request: EditorCompileQueueRequest
): boolean {
  const currentWorkspace = createEditorCompileWorkspace(state)
  const requestWorkspace = request.workspace

  return (
    compilerFeaturesKey(currentWorkspace.experimentalFeatures) === compilerFeaturesKey(requestWorkspace.experimentalFeatures) &&
    currentWorkspace.rootPath === requestWorkspace.rootPath &&
    currentWorkspace.mainFilePath === requestWorkspace.mainFilePath &&
    currentWorkspace.rootAccess === requestWorkspace.rootAccess &&
    // A save acknowledgement can change disk metadata while this exact input is still rendering.
    // Dropping that frame would leave no presentation: equal inputs intentionally do not recompile.
    (currentWorkspace.diskRevision === requestWorkspace.diskRevision ||
      canApplyEditorCompileResult(state, request))
  )
}
