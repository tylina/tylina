import type { EditorState } from '../types'
import { isDocumentEditingSurfaceActive } from './document-editing'
import { hasActiveDocumentFeedback } from './document-feedback-invariant'
import { applyDocumentPlaceholderAnchorRange } from './document-targets'
import { createCollapsedSourceRange } from '../source-text'
import { readWorkspaceMainSource } from '../workspace-source'

export function applyDocumentEmptySourcePlaceholderAnchor(state: EditorState): EditorState {
  const source = readWorkspaceMainSource(state.workspace)
  if (
    source.length !== 0 ||
    !isDocumentEditingSurfaceActive(state) ||
    hasActiveDocumentFeedback(state)
  ) {
    return state
  }

  return applyDocumentPlaceholderAnchorRange(
    state,
    createCollapsedSourceRange({
      source,
      mainFilePath: state.workspace.mainFilePath,
      offset: 0
    })
  )
}
