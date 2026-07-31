import type { EditorState } from './types'

export function hasTransientPreview(state: EditorState): boolean {
  return Boolean(
    state.sourceLensPreview ||
    state.preamblePreview ||
    state.sourceComposition ||
    state.documentNodeDragPreview ||
    state.documentComposition ||
    state.documentInlineMarkupProjection ||
    state.documentAnchor ||
    state.externalEditTransition
  )
}

export function hasCompileOnlyPreview(state: EditorState): boolean {
  return hasTransientPreview(state)
}
