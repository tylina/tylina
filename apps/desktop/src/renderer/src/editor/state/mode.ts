import type { EditingSurface, EditorState, Mode } from '../types'

export function setEditorMode(state: EditorState, mode: Mode): EditorState {
  if (mode === state.mode) {
    return state
  }

  return {
    ...state,
    mode,
    activeEditingSurface: createActiveEditingSurfaceForModeChange(state, mode)
  }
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

  return { ...state, activeEditingSurface: 'source' }
}

export function activatePrefixEditingSurface(state: EditorState): EditorState {
  if (state.mode !== 'document' && state.mode !== 'split') {
    return state
  }

  if (state.activeEditingSurface === 'prefix') {
    return state
  }

  return { ...state, activeEditingSurface: 'prefix' }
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
