import type {
  DocumentInlineMarkup,
  DocumentTarget,
  SourceRange
} from '@tylina/document-intelligence'

import {
  createSourcePositionForOffset
} from '../source-text'
import type {
  DocumentInlineMarkupProjectionInsertion,
  DocumentInlineMarkupSourceProjection,
  EditorState
} from '../types'

export interface DocumentInlineMarkupProjectionChange {
  rangeOffset: number
  rangeLength: number
  text: string
}

export function applyDocumentInlineMarkupTargetProjection(
  state: EditorState,
  target: DocumentTarget | null
): EditorState {
  if (!canPresentDocumentInlineMarkupProjection(state)) {
    return clearDocumentInlineMarkupSourceProjection(state)
  }
  const inlineMarkups =
    target?.kind === 'text' ? target.inlineMarkups ?? [] : []
  if (inlineMarkups.length === 0) {
    return clearDocumentInlineMarkupSourceProjection(state)
  }
  const filePath = inlineMarkups[0]!.range.filePath
  const source = state.workspace.files[filePath]?.contents
  if (source === undefined) {
    return clearDocumentInlineMarkupSourceProjection(state)
  }
  const projection = createDocumentInlineMarkupSourceProjection({
    source,
    filePath,
    sourceRevision: state.workspace.sourceRevision,
    inlineMarkups
  })
  if (!projection) {
    return clearDocumentInlineMarkupSourceProjection(state)
  }
  if (
    state.documentInlineMarkupProjection?.sourceRevision ===
      projection.sourceRevision &&
    state.documentInlineMarkupProjection.filePath === projection.filePath &&
    state.documentInlineMarkupProjection.projectedSource ===
      projection.projectedSource
  ) {
    return state
  }

  return {
    ...state,
    documentInlineMarkupProjection: projection,
    compileError: null
  }
}

export function clearDocumentInlineMarkupSourceProjection(
  state: EditorState
): EditorState {
  if (!state.documentInlineMarkupProjection) return state
  return {
    ...state,
    documentInlineMarkupProjection: null,
    compileStatus: state.preview.kind === 'loading'
      ? 'first-render-pending'
      : 'compiling',
    compileError: null
  }
}

export function readActiveDocumentInlineMarkupSourceProjection(
  state: EditorState
): DocumentInlineMarkupSourceProjection | null {
  const projection = state.documentInlineMarkupProjection
  return (
    projection &&
    projection.sourceRevision === state.workspace.sourceRevision &&
    canPresentDocumentInlineMarkupProjection(state)
  )
    ? projection
    : null
}

export function createDocumentInlineMarkupSourceProjection({
  source,
  filePath,
  sourceRevision,
  inlineMarkups
}: {
  source: string
  filePath: string
  sourceRevision: number
  inlineMarkups: readonly DocumentInlineMarkup[]
}): DocumentInlineMarkupSourceProjection | null {
  const markups = normalizeInlineMarkups({
    source,
    filePath,
    inlineMarkups
  })
  if (markups.length === 0) return null

  const pendingInsertions = markups.flatMap((markup) => [
    {
      role: 'opening' as const,
      canonicalOffset: markup.openingMarkerRange.start.offset,
      contentBoundaryOffset: markup.contentRange.start.offset,
      text: escapeConfirmedMarker(
        source.slice(
          markup.openingMarkerRange.start.offset,
          markup.openingMarkerRange.end.offset
        )
      )
    },
    {
      role: 'closing' as const,
      canonicalOffset: markup.closingMarkerRange.end.offset,
      contentBoundaryOffset: markup.contentRange.end.offset,
      text: escapeConfirmedMarker(
        source.slice(
          markup.closingMarkerRange.start.offset,
          markup.closingMarkerRange.end.offset
        )
      )
    }
  ]).sort((left, right) =>
    left.canonicalOffset - right.canonicalOffset ||
    projectionInsertionRoleRank(left.role) - projectionInsertionRoleRank(right.role)
  )

  const insertions: DocumentInlineMarkupProjectionInsertion[] = []
  let projectedSource = ''
  let canonicalCursor = 0
  for (const insertion of pendingInsertions) {
    projectedSource += source.slice(canonicalCursor, insertion.canonicalOffset)
    const projectedStartOffset = projectedSource.length
    projectedSource += insertion.text
    insertions.push({
      role: insertion.role,
      canonicalOffset: insertion.canonicalOffset,
      projectedStartOffset,
      projectedEndOffset: projectedSource.length,
      contentBoundaryOffset: insertion.contentBoundaryOffset
    })
    canonicalCursor = insertion.canonicalOffset
  }
  projectedSource += source.slice(canonicalCursor)

  return {
    kind: 'document-inline-markup-source-projection',
    filePath,
    sourceRevision,
    markups,
    insertions,
    projectedSource
  }
}

export function projectDocumentInlineMarkupSourceRange({
  projection,
  range
}: {
  projection: DocumentInlineMarkupSourceProjection
  range: SourceRange
}): SourceRange | null {
  if (range.filePath !== projection.filePath) return null
  const collapsed = range.start.offset === range.end.offset
  const startOffset = projectDocumentInlineMarkupOffset(
    projection,
    range.start.offset,
    collapsed
      ? documentInlineMarkupCaretAffinity(projection, range.start.offset)
      : 'before'
  )
  const endOffset = collapsed
    ? startOffset
    : projectDocumentInlineMarkupOffset(projection, range.end.offset, 'after')
  return sourceRangeForOffsets(
    projection.projectedSource,
    projection.filePath,
    startOffset,
    endOffset
  )
}

export function restoreDocumentInlineMarkupSourceRange({
  projection,
  canonicalSource,
  range
}: {
  projection: DocumentInlineMarkupSourceProjection
  canonicalSource: string
  range: SourceRange
}): SourceRange | null {
  if (range.filePath !== projection.filePath) return null
  const startOffset = restoreDocumentInlineMarkupOffset(
    projection,
    range.start.offset
  )
  const endOffset = restoreDocumentInlineMarkupOffset(
    projection,
    range.end.offset
  )
  return sourceRangeForOffsets(
    canonicalSource,
    projection.filePath,
    Math.min(startOffset, endOffset),
    Math.max(startOffset, endOffset)
  )
}

export function restoreDocumentInlineMarkupTarget({
  projection,
  canonicalSource,
  target
}: {
  projection: DocumentInlineMarkupSourceProjection
  canonicalSource: string
  target: DocumentTarget
}): DocumentTarget | null {
  if (target.range.filePath !== projection.filePath) return target
  const range = restoreDocumentInlineMarkupSemanticRange({
    projection,
    canonicalSource,
    range: target.range
  })
  if (!range) return null
  const textEditRange = target.textEditRange
    ? restoreDocumentInlineMarkupSemanticRange({
        projection,
        canonicalSource,
        range: target.textEditRange
      })
    : null
  if (target.textEditRange && !textEditRange) return null
  const inlineMarkups = target.inlineMarkups?.map((markup) => {
    const markupRange = restoreDocumentInlineMarkupSemanticRange({
      projection,
      canonicalSource,
      range: markup.range
    })
    const openingMarkerRange = restoreDocumentInlineMarkupSemanticRange({
      projection,
      canonicalSource,
      range: markup.openingMarkerRange
    })
    const contentRange = restoreDocumentInlineMarkupSemanticRange({
      projection,
      canonicalSource,
      range: markup.contentRange
    })
    const closingMarkerRange = restoreDocumentInlineMarkupSemanticRange({
      projection,
      canonicalSource,
      range: markup.closingMarkerRange
    })
    return markupRange && openingMarkerRange && contentRange && closingMarkerRange
      ? {
          ...markup,
          range: markupRange,
          openingMarkerRange,
          contentRange,
          closingMarkerRange
        }
      : null
  })
  if (inlineMarkups?.some((markup) => markup === null)) return null
  return {
    ...target,
    range,
    ...(textEditRange ? { textEditRange } : {}),
    ...(inlineMarkups
      ? { inlineMarkups: inlineMarkups as DocumentInlineMarkup[] }
      : {})
  }
}

export function projectDocumentInlineMarkupOffset(
  projection: DocumentInlineMarkupSourceProjection,
  canonicalOffset: number,
  affinity: 'before' | 'after'
): number {
  let projectedOffset = canonicalOffset
  for (const insertion of projection.insertions) {
    if (
      insertion.canonicalOffset < canonicalOffset ||
      (
        insertion.canonicalOffset === canonicalOffset &&
        affinity === 'after'
      )
    ) {
      projectedOffset +=
        insertion.projectedEndOffset - insertion.projectedStartOffset
    }
  }
  return projectedOffset
}

export function restoreDocumentInlineMarkupOffset(
  projection: DocumentInlineMarkupSourceProjection,
  projectedOffset: number
): number {
  let insertedLength = 0
  for (const insertion of projection.insertions) {
    if (projectedOffset < insertion.projectedStartOffset) {
      break
    }
    if (projectedOffset <= insertion.projectedEndOffset) {
      return insertion.contentBoundaryOffset
    }
    insertedLength +=
      insertion.projectedEndOffset - insertion.projectedStartOffset
  }
  return projectedOffset - insertedLength
}

function restoreDocumentInlineMarkupSemanticRange({
  projection,
  canonicalSource,
  range
}: {
  projection: DocumentInlineMarkupSourceProjection
  canonicalSource: string
  range: SourceRange
}): SourceRange | null {
  if (range.filePath !== projection.filePath) return range
  const startOffset = restoreDocumentInlineMarkupSemanticOffset(
    projection,
    range.start.offset
  )
  const endOffset = restoreDocumentInlineMarkupSemanticOffset(
    projection,
    range.end.offset
  )
  return sourceRangeForOffsets(
    canonicalSource,
    projection.filePath,
    Math.min(startOffset, endOffset),
    Math.max(startOffset, endOffset)
  )
}

function restoreDocumentInlineMarkupSemanticOffset(
  projection: DocumentInlineMarkupSourceProjection,
  projectedOffset: number
): number {
  let insertedLength = 0
  for (const insertion of projection.insertions) {
    if (projectedOffset < insertion.projectedStartOffset) break
    if (
      projectedOffset === insertion.projectedStartOffset ||
      projectedOffset === insertion.projectedEndOffset
    ) {
      return insertion.canonicalOffset
    }
    if (projectedOffset < insertion.projectedEndOffset) {
      return insertion.contentBoundaryOffset
    }
    insertedLength +=
      insertion.projectedEndOffset - insertion.projectedStartOffset
  }
  return projectedOffset - insertedLength
}

export function rebaseDocumentInlineMarkupSourceProjection({
  projection,
  previousSource,
  nextSource,
  nextSourceRevision,
  changes
}: {
  projection: DocumentInlineMarkupSourceProjection
  previousSource: string
  nextSource: string
  nextSourceRevision: number
  changes: readonly DocumentInlineMarkupProjectionChange[]
}): DocumentInlineMarkupSourceProjection | null {
  const normalizedChanges = normalizeProjectionChanges(previousSource, changes)
  if (!normalizedChanges || normalizedChanges.length === 0) return null
  if (!changesStayInsideProjectedContent(projection, normalizedChanges)) {
    return null
  }

  const markups = projection.markups.map((markup) => ({
    ...markup,
    range: transformSourceRange(
      markup.range,
      nextSource,
      normalizedChanges,
      'before',
      'after'
    ),
    openingMarkerRange: transformSourceRange(
      markup.openingMarkerRange,
      nextSource,
      normalizedChanges,
      'before',
      'before'
    ),
    contentRange: transformSourceRange(
      markup.contentRange,
      nextSource,
      normalizedChanges,
      'before',
      'after'
    ),
    closingMarkerRange: transformSourceRange(
      markup.closingMarkerRange,
      nextSource,
      normalizedChanges,
      'after',
      'after'
    )
  }))
  if (markups.some((markup) =>
    markup.contentRange.start.offset === markup.contentRange.end.offset
  )) {
    return null
  }

  return createDocumentInlineMarkupSourceProjection({
    source: nextSource,
    filePath: projection.filePath,
    sourceRevision: nextSourceRevision,
    inlineMarkups: markups
  })
}

function normalizeInlineMarkups({
  source,
  filePath,
  inlineMarkups
}: {
  source: string
  filePath: string
  inlineMarkups: readonly DocumentInlineMarkup[]
}): DocumentInlineMarkup[] {
  const normalized: DocumentInlineMarkup[] = []
  for (const markup of inlineMarkups) {
    if (
      markup.range.filePath !== filePath ||
      markup.openingMarkerRange.filePath !== filePath ||
      markup.contentRange.filePath !== filePath ||
      markup.closingMarkerRange.filePath !== filePath ||
      !hasValidMarkupOffsets(source, markup) ||
      !markerMatchesSemanticKind(source, markup)
    ) {
      return []
    }
    if (normalized.some((candidate) =>
      candidate.range.start.offset === markup.range.start.offset &&
      candidate.range.end.offset === markup.range.end.offset
    )) {
      continue
    }
    const inner = normalized.at(-1)
    if (
      inner &&
      (
        markup.contentRange.start.offset > inner.range.start.offset ||
        inner.range.end.offset > markup.contentRange.end.offset
      )
    ) {
      return []
    }
    normalized.push(cloneInlineMarkup(markup))
  }
  return normalized
}

function canPresentDocumentInlineMarkupProjection(state: EditorState): boolean {
  return (
    (state.mode === 'document' || state.mode === 'split') &&
    state.activeEditingSurface === 'document' &&
    !state.sourceLensPreview &&
    !state.sourceComposition &&
    !state.documentNodeDragPreview &&
    !state.documentComposition &&
    !state.documentAnchor &&
    !state.externalEditTransition
  )
}

function hasValidMarkupOffsets(
  source: string,
  markup: DocumentInlineMarkup
): boolean {
  const pairStart = markup.range.start.offset
  const pairEnd = markup.range.end.offset
  const openingStart = markup.openingMarkerRange.start.offset
  const openingEnd = markup.openingMarkerRange.end.offset
  const contentStart = markup.contentRange.start.offset
  const contentEnd = markup.contentRange.end.offset
  const closingStart = markup.closingMarkerRange.start.offset
  const closingEnd = markup.closingMarkerRange.end.offset
  return (
    pairStart === openingStart &&
    openingStart < openingEnd &&
    openingEnd === contentStart &&
    contentStart <= contentEnd &&
    contentEnd === closingStart &&
    closingStart < closingEnd &&
    closingEnd === pairEnd &&
    pairStart >= 0 &&
    pairEnd <= source.length
  )
}

function markerMatchesSemanticKind(
  source: string,
  markup: DocumentInlineMarkup
): boolean {
  const expectedMarker =
    markup.kind === 'strong' ? '*' :
      markup.kind === 'emph' ? '_' : '`'
  const opening = source.slice(
    markup.openingMarkerRange.start.offset,
    markup.openingMarkerRange.end.offset
  )
  const closing = source.slice(
    markup.closingMarkerRange.start.offset,
    markup.closingMarkerRange.end.offset
  )
  return (
    opening.length > 0 &&
    [...opening, ...closing].every((character) => character === expectedMarker)
  )
}

function cloneInlineMarkup(markup: DocumentInlineMarkup): DocumentInlineMarkup {
  return {
    ...markup,
    range: cloneSourceRange(markup.range),
    openingMarkerRange: cloneSourceRange(markup.openingMarkerRange),
    contentRange: cloneSourceRange(markup.contentRange),
    closingMarkerRange: cloneSourceRange(markup.closingMarkerRange)
  }
}

function cloneSourceRange(range: SourceRange): SourceRange {
  return {
    filePath: range.filePath,
    start: { ...range.start },
    end: { ...range.end }
  }
}

function escapeConfirmedMarker(marker: string): string {
  return [...marker].map((character) => `\\${character}`).join('')
}

function projectionInsertionRoleRank(
  role: DocumentInlineMarkupProjectionInsertion['role']
): number {
  return role === 'closing' ? 0 : 1
}

function documentInlineMarkupCaretAffinity(
  projection: DocumentInlineMarkupSourceProjection,
  offset: number
): 'before' | 'after' {
  return projection.markups.some((markup) =>
    markup.range.start.offset === offset
  )
    ? 'before'
    : 'after'
}

function sourceRangeForOffsets(
  source: string,
  filePath: string,
  startOffset: number,
  endOffset: number
): SourceRange | null {
  if (
    startOffset < 0 ||
    endOffset < startOffset ||
    endOffset > source.length
  ) {
    return null
  }
  return {
    filePath,
    start: createSourcePositionForOffset({
      source,
      path: filePath,
      offset: startOffset
    }),
    end: createSourcePositionForOffset({
      source,
      path: filePath,
      offset: endOffset
    })
  }
}

interface NormalizedProjectionChange {
  start: number
  end: number
  text: string
}

function normalizeProjectionChanges(
  source: string,
  changes: readonly DocumentInlineMarkupProjectionChange[]
): NormalizedProjectionChange[] | null {
  const normalized = changes.map((change) => ({
    start: change.rangeOffset,
    end: change.rangeOffset + change.rangeLength,
    text: change.text
  })).sort((left, right) => left.start - right.start)
  let previousEnd = 0
  for (const change of normalized) {
    if (
      change.start < previousEnd ||
      change.start < 0 ||
      change.end < change.start ||
      change.end > source.length
    ) {
      return null
    }
    previousEnd = change.end
  }
  return normalized
}

function changesStayInsideProjectedContent(
  projection: DocumentInlineMarkupSourceProjection,
  changes: readonly NormalizedProjectionChange[]
): boolean {
  return changes.every((change) =>
    projection.markups.every((markup) =>
      markup.contentRange.start.offset <= change.start &&
      change.end <= markup.contentRange.end.offset
    )
  )
}

function transformSourceRange(
  range: SourceRange,
  nextSource: string,
  changes: readonly NormalizedProjectionChange[],
  startAffinity: 'before' | 'after',
  endAffinity: 'before' | 'after'
): SourceRange {
  const startOffset = transformOffset(range.start.offset, changes, startAffinity)
  const endOffset = transformOffset(range.end.offset, changes, endAffinity)
  return sourceRangeForOffsets(
    nextSource,
    range.filePath,
    startOffset,
    endOffset
  )!
}

function transformOffset(
  offset: number,
  changes: readonly NormalizedProjectionChange[],
  affinity: 'before' | 'after'
): number {
  let delta = 0
  for (const change of changes) {
    if (offset < change.start) break
    const replacementEnd = change.start + delta + change.text.length
    if (offset === change.start && change.start === change.end) {
      if (affinity === 'after') delta += change.text.length
      continue
    }
    if (offset <= change.end) {
      return affinity === 'before'
        ? change.start + delta
        : replacementEnd
    }
    delta += change.text.length - (change.end - change.start)
  }
  return offset + delta
}
