import type { EditorState } from './types'

export function hasTransientPreview(state: EditorState): boolean {
  return Boolean(
    state.sourceLensPreview ||
    state.sourceComposition ||
    state.documentNodeDragPreview ||
    state.documentComposition ||
    state.documentAnchor ||
    state.externalEditTransition
  )
}

export function hasCompileOnlyPreview(state: EditorState): boolean {
  return hasTransientPreview(state)
}
