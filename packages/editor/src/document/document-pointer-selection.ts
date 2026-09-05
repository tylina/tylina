import type {
  DocumentTarget,
  DocumentTargetDirection,
  SourceRange
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentDragSelection,
  applyResolvedDocumentSelectionMove,
  canDocumentInteractWithSourceRange,
  createSourceRangeForSelection,
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import { isSameSourceRange } from '../editor/source-range'

type DocumentPointerSelectionProvider = Pick<
  TylinaApi['documentIntelligence'],
  'documentTargetForSourceOffset'
>

export interface DocumentPointerSelection {
  kind: 'drag' | 'shift-click'
  filePath: string
  direction: Extract<DocumentTargetDirection, 'left' | 'right'>
  anchorOffset: number
  previousFocusOffset: number
  candidateOffset: number
  contextRange: SourceRange
  capturedAnchorOffset: number | null
  capturedFocusOffset: number | null
}

export function createDocumentDragPointerSelection({
  state,
  anchorRange,
  focusRange
}: {
  state: EditorState
  anchorRange: SourceRange
  focusRange: SourceRange
}): DocumentPointerSelection | null {
  if (
    anchorRange.filePath !== focusRange.filePath ||
    !canDocumentInteractWithSourceRange(state, anchorRange) ||
    !canDocumentInteractWithSourceRange(state, focusRange)
  ) {
    return null
  }

  const source = state.workspace.files[anchorRange.filePath]?.contents
  if (source === undefined) {
    return null
  }
  const anchorStart = Math.min(anchorRange.start.offset, anchorRange.end.offset)
  const anchorEnd = Math.max(anchorRange.start.offset, anchorRange.end.offset)
  const focusStart = Math.min(focusRange.start.offset, focusRange.end.offset)
  const focusEnd = Math.max(focusRange.start.offset, focusRange.end.offset)
  const direction = focusStart < anchorStart ? 'left' : 'right'
  const anchorOffset = direction === 'left' ? anchorEnd : anchorStart
  const candidateOffset = direction === 'left' ? focusStart : focusEnd
  const contextRange = createSourceRangeForSelection({
    source,
    mainFilePath: anchorRange.filePath,
    selection: { start: anchorOffset, end: anchorOffset }
  })
  if (!contextRange) {
    return null
  }

  return {
    kind: 'drag',
    filePath: anchorRange.filePath,
    direction,
    anchorOffset,
    previousFocusOffset: anchorOffset,
    candidateOffset,
    contextRange,
    capturedAnchorOffset: null,
    capturedFocusOffset: null
  }
}

export function createDocumentShiftClickPointerSelection({
  state,
  focusRange
}: {
  state: EditorState
  focusRange: SourceRange
}): DocumentPointerSelection | null {
  const currentRange = state.selectedSourceRange
  if (
    !currentRange ||
    currentRange.filePath !== focusRange.filePath ||
    !canDocumentInteractWithSourceRange(state, currentRange) ||
    !canDocumentInteractWithSourceRange(state, focusRange)
  ) {
    return null
  }

  const anchorOffset =
    state.documentSelectionAnchorOffset ?? currentRange.start.offset
  const previousFocusOffset =
    state.documentSelectionFocusOffset ?? currentRange.end.offset
  const focusStart = Math.min(focusRange.start.offset, focusRange.end.offset)
  const focusEnd = Math.max(focusRange.start.offset, focusRange.end.offset)
  const direction = focusEnd <= anchorOffset ? 'left' : 'right'

  return {
    kind: 'shift-click',
    filePath: focusRange.filePath,
    direction,
    anchorOffset,
    previousFocusOffset,
    candidateOffset: direction === 'left' ? focusStart : focusEnd,
    contextRange: currentRange,
    capturedAnchorOffset: state.documentSelectionAnchorOffset,
    capturedFocusOffset: state.documentSelectionFocusOffset
  }
}

export function resolveDocumentPointerSelectionTarget({
  provider,
  state,
  selection
}: {
  provider: DocumentPointerSelectionProvider
  state: EditorState
  selection: DocumentPointerSelection
}): Promise<DocumentTarget | null> {
  return provider.documentTargetForSourceOffset({
    workspace: createWorkspaceProviderInput(state.workspace),
    filePath: selection.filePath,
    offset: selection.candidateOffset,
    context: {
      selectedStartOffset: selection.contextRange.start.offset,
      selectedEndOffset: selection.contextRange.end.offset,
      originStartOffset: selection.previousFocusOffset,
      originEndOffset: selection.previousFocusOffset,
      direction: selection.direction,
      intent: 'select'
    }
  })
}

export function applyDocumentPointerSelectionPreview(
  state: EditorState,
  selection: DocumentPointerSelection
): EditorState {
  if (selection.kind !== 'drag') {
    return state
  }
  const source = state.workspace.files[selection.filePath]?.contents
  if (source === undefined) {
    return state
  }
  const selectedSourceRange = createSourceRangeForSelection({
    source,
    mainFilePath: selection.filePath,
    selection: {
      start: Math.min(selection.anchorOffset, selection.candidateOffset),
      end: Math.max(selection.anchorOffset, selection.candidateOffset)
    }
  })
  const anchorRange = createSourceRangeForSelection({
    source,
    mainFilePath: selection.filePath,
    selection: {
      start: selection.anchorOffset,
      end: selection.anchorOffset
    }
  })
  const focusRange = createSourceRangeForSelection({
    source,
    mainFilePath: selection.filePath,
    selection: {
      start: selection.candidateOffset,
      end: selection.candidateOffset
    }
  })
  if (!selectedSourceRange || !anchorRange || !focusRange) {
    return state
  }
  return applyDocumentDragSelection(state, {
    selectedSourceRange,
    anchorRange,
    focusRange
  })
}

export function applyResolvedDocumentPointerSelection(
  state: EditorState,
  selection: DocumentPointerSelection,
  target: DocumentTarget | null
): EditorState {
  if (!target || target.range.filePath !== selection.filePath) {
    return state
  }

  let selectionState = state
  if (selection.kind === 'shift-click') {
    if (
      !isSameSourceRange(state.selectedSourceRange, selection.contextRange) ||
      state.documentSelectionAnchorOffset !== selection.capturedAnchorOffset ||
      state.documentSelectionFocusOffset !== selection.capturedFocusOffset
    ) {
      return state
    }
    selectionState = {
      ...state,
      documentSelectionAnchorOffset: selection.anchorOffset,
      documentSelectionFocusOffset: selection.previousFocusOffset
    }
  } else if (!hasCurrentDocumentPointerSelectionPreview(state, selection)) {
    selectionState = applyDocumentDragSelection(state, {
      selectedSourceRange: selection.contextRange,
      anchorRange: selection.contextRange,
      focusRange: selection.contextRange
    })
  }

  return applyResolvedDocumentSelectionMove(
    selectionState,
    selection.direction,
    target
  )
}

function hasCurrentDocumentPointerSelectionPreview(
  state: EditorState,
  selection: DocumentPointerSelection
): boolean {
  const range = state.selectedSourceRange
  return (
    selection.kind === 'drag' &&
    range?.filePath === selection.filePath &&
    range.start.offset ===
      Math.min(selection.anchorOffset, selection.candidateOffset) &&
    range.end.offset ===
      Math.max(selection.anchorOffset, selection.candidateOffset) &&
    state.documentSelectionAnchorOffset === selection.anchorOffset &&
    state.documentSelectionFocusOffset === selection.candidateOffset
  )
}
