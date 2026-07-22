import type { EditorState } from '../types'
import { isDocumentEditingSurfaceActive } from './document-editing'
import { hasActiveDocumentFeedback } from './document-feedback-invariant'
import { applyDocumentPlaceholderAnchorRange } from './document-targets'
import { createCollapsedSourceRange } from '../source-text'
import { readWorkspaceMainSource } from '../workspace-source'

export function applyDocumentBlankPointPlaceholderAnchor(state: EditorState): EditorState {
  const source = readWorkspaceMainSource(state.workspace)
  if (
    !isDocumentEditingSurfaceActive(state) ||
    hasActiveDocumentFeedback(state) ||
    (source.length > 0 && state.selectedSourceRange !== null)
  ) {
    return state
  }

  return applyDocumentPlaceholderAnchorRange(
    state,
    createCollapsedSourceRange({
      source,
      mainFilePath: state.workspace.mainFilePath,
      offset: source.length
    })
  )
}
