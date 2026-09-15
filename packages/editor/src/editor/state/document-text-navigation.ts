import {
  lineEndOffset,
  lineStartOffset,
  nextDocumentWordBoundaryOffset,
  nextSourceOffset,
  previousDocumentWordBoundaryOffset,
  previousSourceOffset,
  sourceOffsetOnAdjacentLine
} from '../source-text'
import type { SourceSelection } from '../source-pane'
import type {
  DocumentArrowDirection,
  DocumentMoveGranularity
} from '../types'

export function isBackwardDocumentArrowDirection(
  direction: DocumentArrowDirection
): boolean {
  return direction === 'left' || direction === 'up'
}

export function createDocumentSelectionMoveFocusOffset(
  source: string,
  focusOffset: number,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity
): number {
  if (granularity === 'document') {
    return isBackwardDocumentArrowDirection(direction) ? 0 : source.length
  }
  if (granularity === 'visualLine') {
    if (direction === 'left') return lineStartOffset(source, focusOffset)
    if (direction === 'right') return lineEndOffset(source, focusOffset)
  }
  if (direction === 'left') {
    return granularity === 'word'
      ? previousDocumentWordBoundaryOffset(source, focusOffset)
      : previousSourceOffset(source, focusOffset)
  }
  if (direction === 'right') {
    return granularity === 'word'
      ? nextDocumentWordBoundaryOffset(source, focusOffset)
      : nextSourceOffset(source, focusOffset)
  }
  return sourceOffsetOnAdjacentLine(source, focusOffset, direction)
}

export function createDocumentExtendedSelectionFocusOffset(
  source: string,
  focusOffset: number,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity
): number {
  const nextOffset = createDocumentSelectionMoveFocusOffset(
    source,
    focusOffset,
    direction,
    granularity
  )
  if (nextOffset !== focusOffset || (direction !== 'up' && direction !== 'down')) {
    return nextOffset
  }

  // Match the real visual-selection boundary contract when no rendered
  // origin is available, such as a provider placeholder after an equation.
  return direction === 'up'
    ? lineStartOffset(source, focusOffset)
    : lineEndOffset(source, focusOffset)
}

export function createDocumentCaretMoveOffset(
  source: string,
  selection: SourceSelection,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity
): number {
  if (selection.start !== selection.end) {
    return isBackwardDocumentArrowDirection(direction)
      ? selection.start
      : selection.end
  }
  return createDocumentSelectionMoveFocusOffset(
    source,
    selection.start,
    direction,
    granularity
  )
}
