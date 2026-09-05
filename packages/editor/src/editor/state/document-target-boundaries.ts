import type { SourceRange } from '@tylina/document-intelligence'

import { cloneSourceRange, isCollapsedSourceRange, isSameSourceRange } from '../source-range'
import {
  createCollapsedSourceRange,
  nextSourceOffset,
  previousSourceOffset
} from '../source-text'
import { createSourceSelectionForRange } from '../source-pane'
import type { DocumentArrowDirection, EditorState } from '../types'
import { isDocumentEditingSurfaceActive } from './document-editing'

export function createDocumentTargetBoundaryMoveRange(
  state: EditorState,
  range: SourceRange,
  direction: DocumentArrowDirection
): SourceRange | null {
  const source = state.workspace.files[range.filePath]?.contents
  if (source === undefined) {
    return null
  }
  const selection = createSourceSelectionForRange({
    source,
    mainFilePath: range.filePath,
    selectedSourceRange: range
  })
  if (!selection) {
    return null
  }

  return createCollapsedSourceRange({
    source,
    mainFilePath: range.filePath,
    offset:
      direction === 'left' || direction === 'up'
        ? previousSourceOffset(source, selection.start)
        : nextSourceOffset(source, selection.end)
  })
}

export function createSelectedDocumentStructureBoundaryMoveRange(
  state: EditorState,
  direction: DocumentArrowDirection
): SourceRange | null {
  const returnTarget = state.documentStructureSelectionReturnTarget
  const selectedRange = state.selectedSourceRange
  if (
    !returnTarget ||
    returnTarget.enteredByDirection !== direction ||
    !selectedRange ||
    isCollapsedSourceRange(selectedRange) ||
    !isDocumentEditingSurfaceActive(state) ||
    (
      !returnTarget.openEnded &&
      !isStrictlyInsideSourceRange(returnTarget.originRange, selectedRange)
    )
  ) {
    return null
  }

  const source = state.workspace.files[selectedRange.filePath]?.contents
  if (source === undefined) return null

  return createCollapsedSourceRange({
    source,
    mainFilePath: selectedRange.filePath,
    offset:
      direction === 'left' || direction === 'up'
        ? previousSourceOffset(source, selectedRange.start.offset)
        : selectedRange.end.offset
  })
}

export function createDocumentOpenEndedExitSourceRange(
  state: EditorState,
  direction: DocumentArrowDirection
): SourceRange | null {
  if (
    (direction !== 'right' && direction !== 'down') ||
    !isDocumentEditingSurfaceActive(state) ||
    !state.selectedSourceRange ||
    isCollapsedSourceRange(state.selectedSourceRange)
  ) {
    return null
  }

  const sourceTarget =
    state.documentInvisibleSourceTarget ?? state.documentProviderCoarseTarget
  if (
    sourceTarget?.openEnded &&
    isSameSourceRange(state.selectedSourceRange, sourceTarget.range)
  ) {
    return cloneSourceRange(sourceTarget.range)
  }

  return state.documentStructureSelectionReturnTarget?.openEnded
    ? cloneSourceRange(state.selectedSourceRange)
    : null
}

function isStrictlyInsideSourceRange(
  candidate: SourceRange,
  container: SourceRange
): boolean {
  return (
    candidate.filePath === container.filePath &&
    container.start.offset < candidate.start.offset &&
    candidate.end.offset < container.end.offset
  )
}
