import type { SourceRange } from '@tylina/document-intelligence'

import type { EditorState } from '../editor/state'
import { isSameSourceRange } from './app-bridge'
import { createDocumentTargetSourceLensDraft } from './model'

export interface DocumentSelectionActivationRequest {
  range: SourceRange
  sourceRevision: number
}

export type DocumentSelectionActivationDisposition =
  | 'activate'
  | 'cancel'
  | 'wait'

export function resolveDocumentSelectionActivation({
  request,
  state,
  isDocumentEditingSurfaceActive,
  hasSourceLensDraft,
  hasSelectedWorkspaceSourceText
}: {
  request: DocumentSelectionActivationRequest
  state: EditorState
  isDocumentEditingSurfaceActive: boolean
  hasSourceLensDraft: boolean
  hasSelectedWorkspaceSourceText: boolean
}): DocumentSelectionActivationDisposition {
  if (
    hasSourceLensDraft ||
    !isDocumentEditingSurfaceActive ||
    state.workspace.sourceRevision !== request.sourceRevision ||
    state.compileStatus === 'failed' ||
    !isSameSourceRange(state.selectedSourceRange, request.range)
  ) {
    return 'cancel'
  }

  const targetReady = createDocumentTargetSourceLensDraft(state) !== null
  const visibleSelectionReady =
    hasSelectedWorkspaceSourceText &&
    state.selectedRenderedSelectionBoxes.length > 0
  return targetReady || visibleSelectionReady ? 'activate' : 'wait'
}
