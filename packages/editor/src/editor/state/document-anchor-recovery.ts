import type { SourceRange } from '@tylina/document-intelligence'

import {
  createCollapsedSourceRange
} from '../source-text'
import { isSameSourceRange } from '../source-range'
import type {
  DocumentAnchorFallbackFeedback,
  DocumentArrowDirection,
  DocumentInvisibleSourceTarget,
  DocumentMoveGranularity,
  DocumentProviderCoarseTarget,
  EditorState
} from '../types'
import { createDocumentCaretMoveOffset } from './document-text-navigation'

export function resolveDocumentAnchorFallbackFeedback(
  state: EditorState,
  fallbackRange: SourceRange | null
): DocumentAnchorFallbackFeedback | null {
  if (!fallbackRange) return null

  const inherited = state.documentAnchor?.pageCountMismatchFallbackFeedback
  if (
    inherited &&
    isSameSourceRange(
      state.documentAnchor?.pageCountMismatchFallbackRange ?? null,
      fallbackRange
    )
  ) {
    return cloneDocumentAnchorFallbackFeedback(inherited)
  }
  if (!isSameSourceRange(state.selectedSourceRange, fallbackRange)) return null

  return {
    selectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
      ...position
    })),
    selectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map((box) => ({
      ...box
    })),
    documentInvisibleSourceTarget: cloneInvisibleSourceTarget(
      state.documentInvisibleSourceTarget
    ),
    documentProviderCoarseTarget: cloneProviderCoarseTarget(
      state.documentProviderCoarseTarget
    )
  }
}

export function cloneDocumentAnchorFallbackFeedback(
  feedback: DocumentAnchorFallbackFeedback | null | undefined
): DocumentAnchorFallbackFeedback | null {
  if (!feedback) return null
  return {
    selectedRenderedPositions: feedback.selectedRenderedPositions.map((position) => ({
      ...position
    })),
    selectedRenderedSelectionBoxes: feedback.selectedRenderedSelectionBoxes.map((box) => ({
      ...box
    })),
    documentInvisibleSourceTarget: cloneInvisibleSourceTarget(
      feedback.documentInvisibleSourceTarget
    ),
    documentProviderCoarseTarget: cloneProviderCoarseTarget(
      feedback.documentProviderCoarseTarget
    )
  }
}

export function hasSameDocumentAnchorFallbackFeedback(
  left: DocumentAnchorFallbackFeedback | null | undefined,
  right: DocumentAnchorFallbackFeedback | null | undefined
): boolean {
  if (!left || !right) return left === right || (!left && !right)
  return (
    JSON.stringify(left.selectedRenderedPositions) ===
      JSON.stringify(right.selectedRenderedPositions) &&
    JSON.stringify(left.selectedRenderedSelectionBoxes) ===
      JSON.stringify(right.selectedRenderedSelectionBoxes) &&
    JSON.stringify(left.documentInvisibleSourceTarget) ===
      JSON.stringify(right.documentInvisibleSourceTarget) &&
    JSON.stringify(left.documentProviderCoarseTarget) ===
      JSON.stringify(right.documentProviderCoarseTarget)
  )
}

export function createDocumentAnchorRecoveryMoveRange(
  state: EditorState,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity
): SourceRange | null {
  const recovery = state.documentAnchorPageCountRecovery
  if (
    !recovery ||
    (recovery.direction !== undefined && recovery.direction !== direction) ||
    !isSameSourceRange(state.selectedSourceRange, recovery.stableRange)
  ) {
    return null
  }

  const source = state.workspace.files[recovery.skippedRange.filePath]?.contents
  if (source === undefined) return null
  const offset = createDocumentCaretMoveOffset(
    source,
    {
      start: recovery.skippedRange.start.offset,
      end: recovery.skippedRange.end.offset
    },
    direction,
    granularity
  )
  return createCollapsedSourceRange({
    source,
    mainFilePath: recovery.skippedRange.filePath,
    offset
  })
}

function cloneInvisibleSourceTarget(
  target: DocumentInvisibleSourceTarget | null
): DocumentInvisibleSourceTarget | null {
  return target
    ? {
        ...target,
        range: cloneRange(target.range),
        returnRange: cloneRange(target.returnRange),
        anchorBoxes: target.anchorBoxes.map((box) => ({ ...box }))
      }
    : null
}

function cloneProviderCoarseTarget(
  target: DocumentProviderCoarseTarget | null
): DocumentProviderCoarseTarget | null {
  return target
    ? {
        ...target,
        range: cloneRange(target.range),
        returnRange: cloneRange(target.returnRange),
        anchorBoxes: target.anchorBoxes.map((box) => ({ ...box }))
      }
    : null
}

function cloneRange(range: SourceRange): SourceRange {
  return {
    filePath: range.filePath,
    start: { ...range.start },
    end: { ...range.end }
  }
}
