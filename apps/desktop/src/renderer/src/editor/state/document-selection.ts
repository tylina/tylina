import type { SourceRange } from '@tylina/document-intelligence'
import { createDocumentTextRunSelection } from '../source-text'
import {
  createSourceRangeBetweenSourceRanges,
  createSourceRangeForSelection
} from '../source-pane'
import { isSameSourceRange } from '../source-range'
import type { EditorState } from '../types'
import {
  applySelectedSourceRange
} from './source-selection'
import { canDocumentInteractWithSourceRange } from './document-interaction-scope'

export function applySelectionLadderExpansion(
  state: EditorState,
  expandedSourceRange: SourceRange
): EditorState {
  const currentRange = state.selectedSourceRange
  if (!currentRange || isSameSourceRange(currentRange, expandedSourceRange)) {
    return state
  }

  return {
    ...applySelectedSourceRange(state, expandedSourceRange),
    selectionLadderStack: [...state.selectionLadderStack, currentRange]
  }
}

export function applySelectionLadderShrink(state: EditorState): EditorState {
  const previousRange = state.selectionLadderStack.at(-1)
  if (!previousRange) {
    return state
  }

  return {
    ...applySelectedSourceRange(state, previousRange),
    selectionLadderStack: state.selectionLadderStack.slice(0, -1)
  }
}

export function hasSameResolvedDocumentStructureSelection(
  state: EditorState,
  selectedSourceRange: SourceRange
): boolean {
  return (
    isSameSourceRange(state.selectedSourceRange, selectedSourceRange) &&
    state.documentAnchor === null &&
    state.selectionLadderStack.length === 0 &&
    state.documentStructureSelectionReturnTarget === null &&
    state.documentInvisibleSourceTarget === null &&
    state.documentProviderCoarseTarget === null &&
    state.documentSelectionAnchorOffset === null &&
    state.documentSelectionFocusOffset === null &&
    state.selectedRenderedPositions.length === 0
  )
}

export function pickNextSelectionLadderRange(
  currentRange: SourceRange,
  ranges: SourceRange[]
): SourceRange | null {
  return ranges.find((range) => isStrictlyLargerSourceRange(range, currentRange)) ?? null
}

function isStrictlyLargerSourceRange(candidate: SourceRange, current: SourceRange): boolean {
  if (candidate.filePath !== current.filePath) {
    return false
  }

  const candidateStart = Math.min(candidate.start.offset, candidate.end.offset)
  const candidateEnd = Math.max(candidate.start.offset, candidate.end.offset)
  const currentStart = Math.min(current.start.offset, current.end.offset)
  const currentEnd = Math.max(current.start.offset, current.end.offset)

  return (
    candidateStart <= currentStart &&
    currentEnd <= candidateEnd &&
    (candidateStart < currentStart || currentEnd < candidateEnd)
  )
}

export function applyDocumentDragSelection(
  state: EditorState,
  {
    selectedSourceRange,
    anchorRange,
    focusRange
  }: {
    selectedSourceRange: SourceRange
    anchorRange: SourceRange
    focusRange: SourceRange
  }
): EditorState {
  if (
    !canDocumentInteractWithSourceRange(state, selectedSourceRange) ||
    !canDocumentInteractWithSourceRange(state, anchorRange) ||
    !canDocumentInteractWithSourceRange(state, focusRange)
  ) {
    return state
  }

  const canContinueSameFileSelection =
    selectedSourceRange.filePath === anchorRange.filePath &&
    anchorRange.filePath === focusRange.filePath
  const documentSelectionAnchorOffset = canContinueSameFileSelection
    ? anchorRange.start.offset
    : null
  const documentSelectionFocusOffset = canContinueSameFileSelection
    ? focusRange.end.offset
    : null

  if (
    isSameSourceRange(state.selectedSourceRange, selectedSourceRange) &&
    state.documentSelectionAnchorOffset === documentSelectionAnchorOffset &&
    state.documentSelectionFocusOffset === documentSelectionFocusOffset
  ) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath:
      state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    documentAnchor: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset,
    documentSelectionFocusOffset,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function applyDocumentSelectAll(state: EditorState): EditorState {
  const filePath = state.selectedSourceRange?.filePath ?? state.activeSourceFilePath
  const source = state.workspace.files[filePath]?.contents
  if (source === undefined) {
    return state
  }

  const selectedSourceRange = createSourceRangeForSelection({
    source,
    mainFilePath: filePath,
    selection: { start: 0, end: source.length }
  })
  const anchorRange = createSourceRangeForSelection({
    source,
    mainFilePath: filePath,
    selection: { start: 0, end: 0 }
  })
  const focusRange = createSourceRangeForSelection({
    source,
    mainFilePath: filePath,
    selection: { start: source.length, end: source.length }
  })

  return selectedSourceRange && anchorRange && focusRange
    ? applyDocumentDragSelection(state, {
        selectedSourceRange,
        anchorRange,
        focusRange
      })
    : state
}

export function applyDocumentSelectAllExpansion(state: EditorState): EditorState {
  const currentRange = state.selectedSourceRange
  const selected = applyDocumentSelectAll(state)
  if (
    !currentRange ||
    !selected.selectedSourceRange ||
    isSameSourceRange(currentRange, selected.selectedSourceRange)
  ) {
    return selected
  }
  return {
    ...selected,
    selectionLadderStack: [...state.selectionLadderStack, currentRange]
  }
}

export function applyDocumentShiftClickSelection(
  state: EditorState,
  focusRange: SourceRange
): EditorState {
  const currentRange = state.selectedSourceRange
  if (!currentRange || currentRange.filePath !== focusRange.filePath) {
    return state
  }

  const source = state.workspace.files[focusRange.filePath]?.contents
  if (source === undefined) {
    return state
  }

  const anchorOffset =
    state.documentSelectionAnchorOffset !== null
      ? state.documentSelectionAnchorOffset
      : currentRange.start.offset
  const anchorRange = createSourceRangeForSelection({
    source,
    mainFilePath: focusRange.filePath,
    selection: { start: anchorOffset, end: anchorOffset }
  })
  if (!anchorRange) {
    return state
  }

  const selectedRange = createSourceRangeBetweenSourceRanges({
    source,
    anchorRange,
    focusRange
  })

  return selectedRange
    ? applyDocumentDragSelection(state, {
        selectedSourceRange: selectedRange,
        anchorRange,
        focusRange
      })
    : state
}

export function canApplyResolvedDocumentDragSelection({
  currentRequestId,
  lastAppliedRequestId,
  requestId,
  requireActiveDrag,
  hasActiveDrag
}: {
  currentRequestId: number
  lastAppliedRequestId: number
  requestId: number
  requireActiveDrag: boolean
  hasActiveDrag: boolean
}): boolean {
  if (requestId <= lastAppliedRequestId) {
    return false
  }

  if (requireActiveDrag) {
    return hasActiveDrag
  }

  return requestId === currentRequestId
}

export function applyDocumentDoubleClickSelection(
  state: EditorState,
  focusRange: SourceRange
): EditorState {
  const source = state.workspace.files[focusRange.filePath]?.contents
  if (source === undefined) {
    return state
  }

  const selection = createDocumentTextRunSelection({
    source,
    focusRange
  })
  if (!selection) {
    return state
  }

  const selectedSourceRange = createSourceRangeForSelection({
    source,
    mainFilePath: focusRange.filePath,
    selection
  })
  const anchorRange = createSourceRangeForSelection({
    source,
    mainFilePath: focusRange.filePath,
    selection: { start: selection.start, end: selection.start }
  })
  const focusBoundaryRange = createSourceRangeForSelection({
    source,
    mainFilePath: focusRange.filePath,
    selection: { start: selection.end, end: selection.end }
  })

  return selectedSourceRange && anchorRange && focusBoundaryRange
    ? applyDocumentDragSelection(state, {
        selectedSourceRange,
        anchorRange,
        focusRange: focusBoundaryRange
      })
    : state
}
