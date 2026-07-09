import type { SourceRange } from '@tylina/document-intelligence'
import { isDocumentAnchorPreviewPatch } from '../pending-source-patch'
import type { EditorState, PendingSourcePatch } from '../types'

export function createPendingSourcePatchAfterClearingDocumentAnchor(
  state: EditorState,
  selectedSourceRange: SourceRange | null
): PendingSourcePatch | null {
  if (!isDocumentAnchorPreviewPatch(state.pendingSourcePatch)) {
    return state.pendingSourcePatch
  }

  const committedSource =
    state.workspace.files[state.workspace.mainFilePath]?.contents ?? state.source
  if (committedSource === state.source) {
    return null
  }

  return {
    selectedSourceRange,
    ...(state.pendingSourcePatch.historyGroup
      ? { historyGroup: state.pendingSourcePatch.historyGroup }
      : {})
  }
}
