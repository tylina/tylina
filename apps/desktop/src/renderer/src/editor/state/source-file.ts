import type { WorkspaceState } from '@tylina/document-intelligence'
import { hasTransientPreview } from '../transient-previews'
import type { EditorState } from '../types'

export function switchEditorWorkspaceMainFile(
  state: EditorState,
  filePath: string
): EditorState {
  const file = state.workspace.files[filePath]
  if (!file || !filePath.endsWith('.typ') || filePath === state.workspace.mainFilePath) {
    return state
  }

  if (hasTransientPreview(state)) {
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
  if (!file || !filePath.endsWith('.typ') || hasTransientPreview(state)) {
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
