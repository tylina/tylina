import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'

export function hasTransientDocumentNodeEditing(
  state: EditorState,
  repository: MonacoWorkspaceSourceRepository,
  hasActiveSourceLens: () => boolean,
  allowedDocumentNodeDragPreviewSessionId: number | null = null
): boolean {
  return Boolean(
    hasActiveSourceLens() ||
    state.sourceLensPreview ||
    state.preamblePreview ||
    state.sourceComposition ||
    (state.documentNodeDragPreview &&
      state.documentNodeDragPreview.sessionId !== allowedDocumentNodeDragPreviewSessionId) ||
    state.documentComposition ||
    state.documentAnchor ||
    repository.hasActiveComposition()
  )
}
