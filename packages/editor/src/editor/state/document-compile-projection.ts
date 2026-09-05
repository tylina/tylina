import type {
  DocumentHitTarget,
  DocumentInlineMarkup,
  DocumentTarget,
  SourceRange
} from '@tylina/document-intelligence'

import { createSourcePositionForOffset } from '../source-text'
import type { DocumentAnchorPreviewPatch, EditorState } from '../types'
import { readEditorCompileInputVariant } from './compile'
import {
  readActiveDocumentInlineMarkupSourceProjection,
  restoreDocumentInlineMarkupSourceRange,
  restoreDocumentInlineMarkupTarget
} from './document-inline-markup-projection'

export function canResolveDocumentCompileTarget(state: EditorState): boolean {
  return matchesTargetBearingCompileVariant(readEditorCompileInputVariant(state))
}

export function restoreDocumentCompileSourceRange(
  state: EditorState,
  range: SourceRange
): SourceRange | null {
  const variant = readEditorCompileInputVariant(state)
  if (variant === 'inline-markup-source') {
    const projection = readActiveDocumentInlineMarkupSourceProjection(state)
    if (!projection || range.filePath !== projection.filePath) return range
    const canonicalSource = state.workspace.files[projection.filePath]?.contents
    return canonicalSource === undefined
      ? null
      : restoreDocumentInlineMarkupSourceRange({
          projection,
          canonicalSource,
          range
        })
  }

  if (variant === 'document-anchor' && state.documentAnchor) {
    const anchor = state.documentAnchor
    if (range.filePath !== anchor.selectedSourceRange.filePath) return range
    const canonicalSource = state.workspace.files[range.filePath]?.contents
    return canonicalSource === undefined
      ? null
      : restoreDocumentAnchorSourceRange({ anchor, canonicalSource, range })
  }

  return variant === 'canonical' ? range : null
}

export function restoreDocumentCompileHitTarget(
  state: EditorState,
  result: DocumentHitTarget
): DocumentHitTarget | null {
  const variant = readEditorCompileInputVariant(state)
  if (variant === 'inline-markup-source') {
    const projection = readActiveDocumentInlineMarkupSourceProjection(state)
    if (!projection) return result
    const canonicalSource = state.workspace.files[projection.filePath]?.contents
    if (canonicalSource === undefined) return null
    const hitRange = result.hitRange.filePath === projection.filePath
      ? restoreDocumentInlineMarkupSourceRange({
          projection,
          canonicalSource,
          range: result.hitRange
        })
      : result.hitRange
    const target = restoreDocumentInlineMarkupTarget({
      projection,
      canonicalSource,
      target: result.target
    })
    return hitRange && target ? { hitRange, target } : null
  }

  if (variant === 'document-anchor' && state.documentAnchor) {
    const anchor = state.documentAnchor
    const filePath = anchor.selectedSourceRange.filePath
    const canonicalSource = state.workspace.files[filePath]?.contents
    return canonicalSource === undefined
      ? null
      : restoreDocumentAnchorHitTarget({
          anchor,
          canonicalSource,
          result
        })
  }

  return variant === 'canonical' ? result : null
}

function matchesTargetBearingCompileVariant(
  variant: ReturnType<typeof readEditorCompileInputVariant>
): boolean {
  return (
    variant === 'canonical' ||
    variant === 'inline-markup-source' ||
    variant === 'document-anchor'
  )
}

function restoreDocumentAnchorHitTarget({
  anchor,
  canonicalSource,
  result
}: {
  anchor: DocumentAnchorPreviewPatch
  canonicalSource: string
  result: DocumentHitTarget
}): DocumentHitTarget | null {
  const hitRange = restoreDocumentAnchorSourceRange({
    anchor,
    canonicalSource,
    range: result.hitRange
  })
  const target = restoreDocumentAnchorTarget({
    anchor,
    canonicalSource,
    target: result.target
  })
  if (!hitRange || !target) return null

  const placeholderAnchor =
    target.kind === 'text' && isProjectedAnchorCaret(anchor, result.hitRange)
  return {
    hitRange,
    target: placeholderAnchor
      ? {
          ...target,
          range: cloneSourceRange(anchor.selectedSourceRange),
          placeholderAnchor: true
        }
      : target
  }
}

function restoreDocumentAnchorTarget({
  anchor,
  canonicalSource,
  target
}: {
  anchor: DocumentAnchorPreviewPatch
  canonicalSource: string
  target: DocumentTarget
}): DocumentTarget | null {
  if (target.range.filePath !== anchor.selectedSourceRange.filePath) return target
  const range = restoreDocumentAnchorSourceRange({
    anchor,
    canonicalSource,
    range: target.range
  })
  const textEditRange = target.textEditRange
    ? restoreDocumentAnchorSourceRange({
        anchor,
        canonicalSource,
        range: target.textEditRange
      })
    : null
  if (!range || (target.textEditRange && !textEditRange)) return null

  const inlineMarkups = restoreDocumentAnchorInlineMarkups({
    anchor,
    canonicalSource,
    inlineMarkups: target.inlineMarkups ?? []
  })
  if (!inlineMarkups) return null
  return {
    ...target,
    range,
    ...(textEditRange ? { textEditRange } : {}),
    inlineMarkups
  }
}

function restoreDocumentAnchorInlineMarkups({
  anchor,
  canonicalSource,
  inlineMarkups
}: {
  anchor: DocumentAnchorPreviewPatch
  canonicalSource: string
  inlineMarkups: readonly DocumentInlineMarkup[]
}): DocumentInlineMarkup[] | null {
  const restored: DocumentInlineMarkup[] = []
  for (const markup of inlineMarkups) {
    const range = restoreDocumentAnchorSourceRange({
      anchor,
      canonicalSource,
      range: markup.range
    })
    const openingMarkerRange = restoreDocumentAnchorSourceRange({
      anchor,
      canonicalSource,
      range: markup.openingMarkerRange
    })
    const contentRange = restoreDocumentAnchorSourceRange({
      anchor,
      canonicalSource,
      range: markup.contentRange
    })
    const closingMarkerRange = restoreDocumentAnchorSourceRange({
      anchor,
      canonicalSource,
      range: markup.closingMarkerRange
    })
    if (!range || !openingMarkerRange || !contentRange || !closingMarkerRange) {
      return null
    }
    restored.push({
      ...markup,
      range,
      openingMarkerRange,
      contentRange,
      closingMarkerRange
    })
  }
  return restored
}

function restoreDocumentAnchorSourceRange({
  anchor,
  canonicalSource,
  range
}: {
  anchor: DocumentAnchorPreviewPatch
  canonicalSource: string
  range: SourceRange
}): SourceRange | null {
  const filePath = anchor.selectedSourceRange.filePath
  if (range.filePath !== filePath) return range
  const insertionOffset = anchor.selectedSourceRange.start.offset
  if (
    anchor.selectedSourceRange.end.offset !== insertionOffset ||
    insertionOffset < 0 ||
    insertionOffset > canonicalSource.length ||
    anchor.anchorSource.length !== canonicalSource.length + 1 ||
    anchor.anchorSource.slice(0, insertionOffset) !==
      canonicalSource.slice(0, insertionOffset) ||
    anchor.anchorSource[insertionOffset] !== '\u00A0' ||
    anchor.anchorSource.slice(insertionOffset + 1) !==
      canonicalSource.slice(insertionOffset) ||
    range.start.offset < 0 ||
    range.end.offset < range.start.offset ||
    range.end.offset > anchor.anchorSource.length
  ) {
    return null
  }
  const startOffset = restoreDocumentAnchorOffset(
    insertionOffset,
    range.start.offset
  )
  const endOffset = restoreDocumentAnchorOffset(
    insertionOffset,
    range.end.offset
  )
  return sourceRangeForOffsets(
    canonicalSource,
    filePath,
    Math.min(startOffset, endOffset),
    Math.max(startOffset, endOffset)
  )
}

function restoreDocumentAnchorOffset(
  insertionOffset: number,
  projectedOffset: number
): number {
  return projectedOffset <= insertionOffset
    ? projectedOffset
    : projectedOffset - 1
}

function isProjectedAnchorCaret(
  anchor: DocumentAnchorPreviewPatch,
  range: SourceRange
): boolean {
  const insertionOffset = anchor.selectedSourceRange.start.offset
  return (
    range.filePath === anchor.selectedSourceRange.filePath &&
    range.start.offset === range.end.offset &&
    (range.start.offset === insertionOffset ||
      range.start.offset === insertionOffset + 1)
  )
}

function sourceRangeForOffsets(
  source: string,
  filePath: string,
  startOffset: number,
  endOffset: number
): SourceRange | null {
  if (startOffset < 0 || endOffset < startOffset || endOffset > source.length) {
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

function cloneSourceRange(range: SourceRange): SourceRange {
  return {
    filePath: range.filePath,
    start: { ...range.start },
    end: { ...range.end }
  }
}
