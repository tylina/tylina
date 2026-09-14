import type { DocumentTargetContext } from '@tylina/document-intelligence'

import { createEditableDocumentSelection } from './document-editing'
import { isSameSourceRange } from '../source-range'
import { isBackwardDocumentArrowDirection } from './document-text-navigation'
import type {
  DocumentArrowDirection,
  EditorState
} from '../types'

export function createDocumentTargetMoveContext(
  state: EditorState,
  direction: DocumentArrowDirection
): DocumentTargetContext | undefined {
  const recovery = state.documentAnchorPageCountRecovery
  if (
    recovery &&
    (recovery.direction === undefined || recovery.direction === direction) &&
    isSameSourceRange(state.selectedSourceRange, recovery.stableRange)
  ) {
    return {
      selectedStartOffset: recovery.stableRange.start.offset,
      selectedEndOffset: recovery.stableRange.end.offset,
      originStartOffset: recovery.skippedRange.start.offset,
      originEndOffset: recovery.skippedRange.end.offset,
      direction
    }
  }

  const sourceTarget =
    state.documentInvisibleSourceTarget ?? state.documentProviderCoarseTarget
  if (
    sourceTarget &&
    sourceTarget.enteredByDirection === direction &&
    isSameSourceRange(state.selectedSourceRange, sourceTarget.range)
  ) {
    return {
      selectedStartOffset: sourceTarget.range.start.offset,
      selectedEndOffset: sourceTarget.range.end.offset,
      originStartOffset: sourceTarget.returnRange.start.offset,
      originEndOffset: sourceTarget.returnRange.end.offset,
      direction
    }
  }

  const selection = createEditableDocumentSelection(state)
  const returnTarget = state.documentStructureSelectionReturnTarget
  if (!selection) {
    return undefined
  }

  if (selection.start === selection.end) {
    return {
      selectedStartOffset: selection.start,
      selectedEndOffset: selection.end,
      originStartOffset: selection.start,
      originEndOffset: selection.end,
      direction
    }
  }

  if (!returnTarget) {
    const originOffset = isBackwardDocumentArrowDirection(direction)
      ? selection.start
      : selection.end
    return {
      selectedStartOffset: selection.start,
      selectedEndOffset: selection.end,
      originStartOffset: originOffset,
      originEndOffset: originOffset,
      direction
    }
  }

  if (returnTarget.enteredByDirection !== direction) {
    return undefined
  }

  const originRange =
    returnTarget.originRange.filePath === state.selectedSourceRange?.filePath
      ? returnTarget.originRange
      : null

  return {
    selectedStartOffset: selection.start,
    selectedEndOffset: selection.end,
    originStartOffset: originRange?.start.offset ?? null,
    originEndOffset: originRange?.end.offset ?? null,
    direction
  }
}
