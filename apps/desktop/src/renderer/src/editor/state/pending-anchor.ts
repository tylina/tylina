import { isDocumentAnchorPreviewPatch } from '../pending-source-patch'
import type { EditorState, PendingSourcePatch } from '../types'

export function createPendingSourcePatchAfterClearingDocumentAnchor(
  state: EditorState,
  _selectedSourceRange: import('@tylina/document-intelligence').SourceRange | null
): PendingSourcePatch | null {
  if (!isDocumentAnchorPreviewPatch(state.pendingSourcePatch)) {
    return state.pendingSourcePatch
  }

  return null
}
