import type { EditingSurface, EditorState, Mode } from '../types'
import {
  clearDocumentInlineMarkupSourceProjection
} from './document-inline-markup-projection'

export function setEditorMode(state: EditorState, mode: Mode): EditorState {
  if (mode === state.mode) {
    return state
  }

  const activeEditingSurface = createActiveEditingSurfaceForModeChange(state, mode)
  const projectedState = activeEditingSurface === 'document'
    ? state
    : clearDocumentInlineMarkupSourceProjection(state)
  return { ...projectedState, mode, activeEditingSurface }
}

export function activateDocumentEditingSurface(state: EditorState): EditorState {
  if (state.mode !== 'document' && state.mode !== 'split') {
    return state
  }

  if (state.activeEditingSurface === 'document') {
    return state
  }

  return { ...state, activeEditingSurface: 'document' }
}

export function activateSourceEditingSurface(state: EditorState): EditorState {
  if (state.mode !== 'source' && state.mode !== 'split') {
    return state
  }

  if (state.activeEditingSurface === 'source') {
    return state
  }

  return {
    ...clearDocumentInlineMarkupSourceProjection(state),
    activeEditingSurface: 'source'
  }
}

export function activatePreambleEditingSurface(state: EditorState): EditorState {
  if (state.mode !== 'document' && state.mode !== 'split') {
    return state
  }

  if (state.activeEditingSurface === 'preamble') {
    return state
  }

  return {
    ...clearDocumentInlineMarkupSourceProjection(state),
    activeEditingSurface: 'preamble'
  }
}

function createActiveEditingSurfaceForModeChange(
  state: EditorState,
  mode: Mode
): EditingSurface {
  if (mode === 'document') {
    return 'document'
  }

  if (mode === 'source') {
    return 'source'
  }

  return state.activeEditingSurface
}
