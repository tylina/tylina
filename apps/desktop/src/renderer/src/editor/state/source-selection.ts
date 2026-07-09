import type {
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'
import { isDocumentAnchorPreviewPatch } from '../pending-source-patch'
import {
  createSourceSelectionForRange
} from '../source-pane'
import { isSameSourceRange } from '../source-range'
import type { EditorState } from '../types'
import { createPendingSourcePatchAfterClearingDocumentAnchor } from './pending-anchor'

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
    !isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
  ) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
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
    !isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
  ) {
    return state
  }

  return {
    ...state,
    activeEditingSurface: 'source',
    activeSourceFilePath: nextActiveSourceFilePath,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(state, null),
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
