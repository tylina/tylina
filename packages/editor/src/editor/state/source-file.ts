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

  if (hasBlockingMainFileSwitchPreview(state)) {
    return state
  }

  const workspace: WorkspaceState = {
    ...state.workspace,
    mainFilePath: filePath
  }

  return {
    ...state,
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
    documentAnchor: null,
    documentAnchorPageCountRecovery: null,
    externalEditTransition: null,
    activeSourceFilePath: filePath
  }
}

function hasBlockingMainFileSwitchPreview(state: EditorState): boolean {
  return Boolean(
    state.sourceLensPreview ||
    state.preamblePreview ||
    state.sourceComposition ||
    state.documentNodeDragPreview ||
    state.documentComposition ||
    state.documentInlineMarkupProjection
  )
}

export function openEditorSourceFile(state: EditorState, filePath: string): EditorState {
  const file = state.workspace.files[filePath]
  // A navigation anchor is disposable geometry, not an uncommitted edit.
  // Keep composition, lens and other editing previews protected during file switches.
  if (!file || hasTransientPreview({ ...state, documentAnchor: null })) {
    return state
  }

  return {
    ...state,
    mode: state.mode === 'document' ? 'split' : state.mode,
    activeEditingSurface: 'source',
    activeSourceFilePath: filePath,
    documentAnchor: null,
    documentAnchorPageCountRecovery: null,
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
