import type {
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'
import {
  createSourceSelectionForRange
} from '../source-pane'
import { isSameSourceRange } from '../source-range'
import type { EditorState } from '../types'

export function applySelectedSourceRange(
  state: EditorState,
  selectedSourceRange: SourceRange | null
): EditorState {
  if (
    selectedSourceRange &&
    !isWorkspaceEditableSourceRange(state.workspace, selectedSourceRange)
  ) {
    return state
  }

  if (
    isSameSourceRange(state.selectedSourceRange, selectedSourceRange) &&
    state.documentAnchor === null &&
    state.documentAnchorPageCountRecovery === null
  ) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    documentAnchor: null,
    documentAnchorPageCountRecovery: null,
    selectedSourceRange,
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

export function applySourceEditorSelection(
  state: EditorState,
  sourceEditorRange: SourceRange | null
): EditorState {
  const nextActiveSourceFilePath =
    sourceEditorRange && state.workspace.files[sourceEditorRange.filePath]
      ? sourceEditorRange.filePath
      : state.activeSourceFilePath

  if (
    state.activeEditingSurface === 'source' &&
    state.selectedSourceRange === null &&
    state.selectionLadderStack.length === 0 &&
    state.documentStructureSelectionReturnTarget === null &&
    state.documentInvisibleSourceTarget === null &&
    state.documentProviderCoarseTarget === null &&
    state.documentSelectionAnchorOffset === null &&
    state.documentSelectionFocusOffset === null &&
    state.selectedRenderedPositions.length === 0 &&
    state.selectedRenderedSelectionBoxes.length === 0 &&
    state.activeSourceFilePath === nextActiveSourceFilePath &&
    state.documentAnchor === null &&
    state.documentAnchorPageCountRecovery === null
  ) {
    return state
  }

  return {
    ...state,
    activeEditingSurface: 'source',
    activeSourceFilePath: nextActiveSourceFilePath,
    documentInlineMarkupProjection: null,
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

export function isWorkspaceEditableSourceRange(
  workspace: WorkspaceState,
  selectedSourceRange: SourceRange
): boolean {
  const source = workspace.files[selectedSourceRange.filePath]?.contents
  if (source === undefined) {
    return false
  }

  return (
    createSourceSelectionForRange({
      source,
      mainFilePath: selectedSourceRange.filePath,
      selectedSourceRange
    }) !== null
  )
}
