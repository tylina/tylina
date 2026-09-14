import type { DocumentTarget, SourceRange } from '@tylina/document-intelligence'

import type { DocumentArrowDirection } from '../../editor/state'
import type { SourceSelection } from '../../editor/state'

export function shouldApplyDocumentPreambleSelection({
  current,
  requested
}: {
  current: SourceSelection | null
  requested: SourceSelection
}): boolean {
  if (!current) return true
  return (
    Math.min(current.start, current.end) !== Math.min(requested.start, requested.end) ||
    Math.max(current.start, current.end) !== Math.max(requested.start, requested.end)
  )
}

export function isSourceRangeInsideDocumentPrefix(
  candidate: SourceRange,
  prefix: SourceRange
): boolean {
  if (
    candidate.filePath !== prefix.filePath ||
    candidate.start.offset < prefix.start.offset ||
    candidate.end.offset > prefix.end.offset
  ) {
    return false
  }

  return prefix.start.offset === prefix.end.offset
    ? candidate.start.offset === prefix.start.offset &&
        candidate.end.offset === prefix.end.offset
    : candidate.start.offset < prefix.end.offset
}

export function isSourceRangeWithinDocumentPrefixEditingRange(
  candidate: SourceRange,
  prefix: SourceRange
): boolean {
  return (
    candidate.filePath === prefix.filePath &&
    candidate.start.offset >= prefix.start.offset &&
    candidate.end.offset <= prefix.end.offset
  )
}

export function shouldPreambleOwnSourceEdit({
  candidate,
  prefix,
  hasInitialEdit
}: {
  candidate: SourceRange
  prefix: SourceRange
  hasInitialEdit: boolean
}): boolean {
  if (!isSourceRangeWithinDocumentPrefixEditingRange(candidate, prefix)) {
    return false
  }

  return !hasInitialEdit ||
    candidate.start.offset !== candidate.end.offset ||
    candidate.end.offset < prefix.end.offset
}

export function shouldOpenDocumentPrefixForTarget(
  target: DocumentTarget | null,
  prefix: SourceRange
): boolean {
  return Boolean(
    target &&
      (target.kind === 'invisibleSource' || target.kind === 'providerCoarse') &&
      isSourceRangeWithinDocumentPrefixEditingRange(target.range, prefix)
  )
}

export function shouldOpenDocumentPrefixForBoundaryMove({
  candidate,
  direction,
  prefix
}: {
  candidate: SourceRange
  direction: DocumentArrowDirection
  prefix: SourceRange
}): boolean {
  return (
    direction === 'up' &&
    candidate.filePath === prefix.filePath &&
    prefix.start.offset === 0 &&
    candidate.start.line <= prefix.end.line
  )
}

export function documentPreambleViewportEndOffset(
  source: string,
  prefixEndOffset: number
): number {
  const end = Math.max(0, Math.min(source.length, prefixEndOffset))
  if (end <= 0 || end >= source.length || source[end - 1] !== '\n') return end
  return end > 1 && source[end - 2] === '\r' ? end - 2 : end - 1
}

export function shouldRequestDocumentPreambleExitAfterDown({
  beforeSelection,
  afterSelection,
  selectionLine,
  prefixEndLine,
  altKey,
  ctrlKey,
  metaKey,
  shiftKey,
  suggestWidgetVisible
}: {
  beforeSelection: { start: number; end: number }
  afterSelection: { start: number; end: number }
  selectionLine: number
  prefixEndLine: number
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  suggestWidgetVisible: boolean
}): boolean {
  return (
    !altKey &&
    !ctrlKey &&
    !metaKey &&
    !shiftKey &&
    !suggestWidgetVisible &&
    beforeSelection.start === beforeSelection.end &&
    afterSelection.start === afterSelection.end &&
    beforeSelection.start === afterSelection.start &&
    beforeSelection.end === afterSelection.end &&
    selectionLine === prefixEndLine
  )
}
