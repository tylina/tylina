import type {
  DocumentInlineMarkup,
  SourceCommandPlan,
  SourceRange
} from './index'

/**
 * Splits provider-confirmed inline markup around a paragraph break.
 *
 * The renderer supplies semantic ranges from the provider. This function only
 * rearranges those exact source ranges; it does not discover Typst structure.
 */
export function createDocumentInlineMarkupBreakPlan({
  source,
  filePath,
  offset,
  inlineMarkups,
  breakText
}: {
  source: string
  filePath: string
  offset: number
  inlineMarkups: readonly DocumentInlineMarkup[]
  breakText: '\n\n'
}): SourceCommandPlan | null {
  const enclosing = inlineMarkups.filter((markup) =>
    markup.range.filePath === filePath &&
    markup.contentRange.start.offset <= offset &&
    offset <= markup.contentRange.end.offset
  )
  if (
    enclosing.length === 0 ||
    enclosing.some((markup) => markup.kind === 'raw') ||
    !isValidNestedMarkupChain(source, filePath, enclosing)
  ) {
    return null
  }

  const outer = enclosing.at(-1)!
  const left = removeSourceRanges(
    source,
    outer.range.start.offset,
    offset,
    enclosing
      .filter((markup) => offset <= markup.contentRange.start.offset)
      .map((markup) => markup.openingMarkerRange)
  )
  const leftClosings = enclosing
    .filter((markup) => offset > markup.contentRange.start.offset)
    .map((markup) => sourceSlice(source, markup.closingMarkerRange))
    .join('')
  const rightOpenings = [...enclosing]
    .reverse()
    .filter((markup) => offset < markup.contentRange.end.offset)
    .map((markup) => sourceSlice(source, markup.openingMarkerRange))
    .join('')
  const right = removeSourceRanges(
    source,
    offset,
    outer.range.end.offset,
    enclosing
      .filter((markup) => offset >= markup.contentRange.end.offset)
      .map((markup) => markup.closingMarkerRange)
  )
  const replacement =
    left + leftClosings + breakText + rightOpenings + right
  const selectionOffset =
    left.length + leftClosings.length + breakText.length + rightOpenings.length

  return {
    edits: [{
      startOffset: outer.range.start.offset,
      endOffset: outer.range.end.offset,
      replacement
    }],
    selectionStartOffset: outer.range.start.offset + selectionOffset,
    selectionEndOffset: outer.range.start.offset + selectionOffset
  }
}

function isValidNestedMarkupChain(
  source: string,
  filePath: string,
  markups: readonly DocumentInlineMarkup[]
): boolean {
  let inner: DocumentInlineMarkup | null = null
  for (const markup of markups) {
    if (
      !isValidMarkup(source, filePath, markup) ||
      (
        inner &&
        (
          markup.contentRange.start.offset > inner.range.start.offset ||
          inner.range.end.offset > markup.contentRange.end.offset
        )
      )
    ) {
      return false
    }
    inner = markup
  }
  return true
}

function isValidMarkup(
  source: string,
  filePath: string,
  markup: DocumentInlineMarkup
): boolean {
  const ranges = [
    markup.range,
    markup.openingMarkerRange,
    markup.contentRange,
    markup.closingMarkerRange
  ]
  return (
    ranges.every((range) =>
      range.filePath === filePath &&
      isValidSourceRange(source, range)
    ) &&
    markup.range.start.offset === markup.openingMarkerRange.start.offset &&
    markup.openingMarkerRange.end.offset === markup.contentRange.start.offset &&
    markup.contentRange.end.offset === markup.closingMarkerRange.start.offset &&
    markup.closingMarkerRange.end.offset === markup.range.end.offset &&
    markup.openingMarkerRange.start.offset <
      markup.openingMarkerRange.end.offset &&
    markup.closingMarkerRange.start.offset <
      markup.closingMarkerRange.end.offset
  )
}

function isValidSourceRange(source: string, range: SourceRange): boolean {
  return (
    Number.isInteger(range.start.offset) &&
    Number.isInteger(range.end.offset) &&
    range.start.offset >= 0 &&
    range.start.offset <= range.end.offset &&
    range.end.offset <= source.length
  )
}

function sourceSlice(source: string, range: SourceRange): string {
  return source.slice(range.start.offset, range.end.offset)
}

function removeSourceRanges(
  source: string,
  start: number,
  end: number,
  ranges: readonly SourceRange[]
): string {
  let result = source.slice(start, end)
  for (const range of [...ranges].sort(
    (left, right) => right.start.offset - left.start.offset
  )) {
    const localStart = range.start.offset - start
    const localEnd = range.end.offset - start
    if (localStart < 0 || localEnd > result.length) return ''
    result = result.slice(0, localStart) + result.slice(localEnd)
  }
  return result
}
