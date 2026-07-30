import type {
  DocumentInlineMarkup,
  SourceRange
} from '@tylina/document-intelligence'

import {
  readActiveDocumentInlineMarkupSourceProjection,
  type EditorState,
  type RenderedSelectionBox
} from '../editor/state'
import type { SourceLensDraft } from '../source-lens/model'
import type { TextInputPlanningTarget } from './document-planned-input-model'

export interface DocumentInlineRawInputTarget {
  markup: DocumentInlineMarkup
  inputRange: SourceRange
  sourceRevision: number
}

export function resolveDocumentInlineRawInputTarget({
  state,
  fallback
}: {
  state: EditorState
  fallback: TextInputPlanningTarget | null
}): DocumentInlineRawInputTarget | null {
  const inputRange =
    state.documentComposition?.sourceRange ?? state.selectedSourceRange
  if (
    !inputRange ||
    inputRange.start.offset !== inputRange.end.offset
  ) {
    return null
  }
  return resolveDocumentInlineRawRange({
    state,
    fallback,
    inputRange,
    requireFallbackOffset: true
  })
}

export function resolveDocumentInlineRawSelectionTarget({
  state,
  fallback
}: {
  state: EditorState
  fallback: TextInputPlanningTarget | null
}): DocumentInlineRawInputTarget | null {
  const inputRange =
    state.documentComposition?.sourceRange ?? state.selectedSourceRange
  if (
    !inputRange ||
    inputRange.start.offset === inputRange.end.offset
  ) {
    return null
  }
  return resolveDocumentInlineRawRange({
    state,
    fallback,
    inputRange,
    requireFallbackOffset: false
  })
}

function resolveDocumentInlineRawRange({
  state,
  fallback,
  inputRange,
  requireFallbackOffset
}: {
  state: EditorState
  fallback: TextInputPlanningTarget | null
  inputRange: SourceRange
  requireFallbackOffset: boolean
}): DocumentInlineRawInputTarget | null {

  const projection = readActiveDocumentInlineMarkupSourceProjection(state)
  const projectedMarkup = projection?.markups
    .filter((markup) =>
      markup.kind === 'raw' &&
      containsRange(markup.contentRange, inputRange)
    )
    .sort((left, right) =>
      sourceRangeLength(left.range) - sourceRangeLength(right.range)
    )[0]
  if (projectedMarkup) {
    return {
      markup: projectedMarkup,
      inputRange,
      sourceRevision: state.workspace.sourceRevision
    }
  }

  if (
    !fallback?.inlineRaw ||
    fallback.sourceRevision !== state.workspace.sourceRevision ||
    fallback.filePath !== inputRange.filePath ||
    (requireFallbackOffset && fallback.offset !== inputRange.start.offset) ||
    !containsRange(fallback.inlineRaw.contentRange, inputRange)
  ) {
    return null
  }

  return {
    markup: fallback.inlineRaw,
    inputRange,
    sourceRevision: fallback.sourceRevision
  }
}

export function canInsertDocumentInlineRawTextDirectly(text: string): boolean {
  return Boolean(text) &&
    !text.includes('`') &&
    !text.includes('\r') &&
    !text.includes('\n')
}

export function createDocumentInlineRawSourceLensDraft({
  state,
  target
}: {
  state: EditorState
  target: DocumentInlineRawInputTarget
}): SourceLensDraft | null {
  const source = state.workspace.files[target.markup.range.filePath]?.contents
  if (
    source === undefined ||
    target.sourceRevision !== state.workspace.sourceRevision
  ) {
    return null
  }

  const start = target.markup.range.start.offset
  const end = target.markup.range.end.offset
  const selectionStart = target.inputRange.start.offset
  const selectionEnd = target.inputRange.end.offset
  if (
    start < 0 ||
    end <= start ||
    end > source.length ||
    selectionStart < target.markup.contentRange.start.offset ||
    selectionEnd > target.markup.contentRange.end.offset
  ) {
    return null
  }

  const value = source.slice(start, end)
  return {
    range: target.markup.range,
    ownerRange: target.inputRange,
    value,
    originalValue: value,
    anchorBoxes: documentInlineRawAnchorBoxes(state),
    sourceRevision: state.workspace.sourceRevision,
    languageVersion: 1,
    initialSelection: {
      start: selectionStart - start,
      end: selectionEnd - start
    },
    triggerKind: 'inline-raw'
  }
}

export function inlineRawMarkupForDocumentTarget(
  target: import('@tylina/document-intelligence').DocumentTarget | null
): DocumentInlineMarkup | null {
  if (
    target?.kind !== 'text' ||
    target.range.start.offset !== target.range.end.offset
  ) {
    return null
  }
  return target.inlineMarkups?.find((markup) =>
    markup.kind === 'raw' &&
    markup.contentRange.filePath === target.range.filePath &&
    markup.contentRange.start.offset <= target.range.start.offset &&
    target.range.start.offset <= markup.contentRange.end.offset
  ) ?? null
}

function containsRange(markupRange: SourceRange, inputRange: SourceRange): boolean {
  return (
    markupRange.filePath === inputRange.filePath &&
    markupRange.start.offset <= inputRange.start.offset &&
    inputRange.end.offset <= markupRange.end.offset
  )
}

function sourceRangeLength(range: SourceRange): number {
  return range.end.offset - range.start.offset
}

function documentInlineRawAnchorBoxes(state: EditorState): RenderedSelectionBox[] {
  if (state.selectedRenderedSelectionBoxes.length > 0) {
    return state.selectedRenderedSelectionBoxes.map((box) => ({ ...box }))
  }
  return state.selectedRenderedPositions.map((position) => ({
    pageIndex: position.pageIndex,
    x: position.x,
    y: position.y,
    width: 2,
    height: position.height
  }))
}
