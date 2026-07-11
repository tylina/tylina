import type { WorkspaceState } from '@tylina/document-intelligence'
import type { EditorState } from '../types'

export function switchEditorWorkspaceMainFile(
  state: EditorState,
  filePath: string
): EditorState {
  const file = state.workspace.files[filePath]
  if (!file || !filePath.endsWith('.typ') || filePath === state.workspace.mainFilePath) {
    return state
  }

  if (state.pendingSourcePatch) {
    return state
  }

  const workspace: WorkspaceState = {
    ...state.workspace,
    mainFilePath: filePath
  }

  return {
    ...state,
    source: file.contents,
    workspace,
    pendingSourcePatch: null,
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    activeSourceFilePath: filePath
  }
}

export function openEditorSourceFile(state: EditorState, filePath: string): EditorState {
  const file = state.workspace.files[filePath]
  if (!file || !filePath.endsWith('.typ') || state.pendingSourcePatch) {
    return state
  }

  return {
    ...state,
    mode: state.mode === 'document' ? 'split' : state.mode,
    activeEditingSurface: 'source',
    activeSourceFilePath: filePath,
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}
