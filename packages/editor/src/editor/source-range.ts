import type { SourceRange } from '@tylina/document-intelligence'

export function cloneSourceRange(range: SourceRange): SourceRange {
  return {
    filePath: range.filePath,
    start: { ...range.start },
    end: { ...range.end }
  }
}

export function isCollapsedSourceRange(range: SourceRange): boolean {
  return range.start.offset === range.end.offset
}

export function isSameSourceRange(
  left: SourceRange | null,
  right: SourceRange | null
): boolean {
  if (left === right) {
    return true
  }

  if (!left || !right) {
    return false
  }

  return (
    left.filePath === right.filePath &&
    left.start.path === right.start.path &&
    left.start.offset === right.start.offset &&
    left.end.path === right.end.path &&
    left.end.offset === right.end.offset
  )
}
