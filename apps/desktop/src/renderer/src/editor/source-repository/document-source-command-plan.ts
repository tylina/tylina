import type { SourceCommandPlan } from '@tylina/document-intelligence'

import type { SourceSelection } from '../source-pane'

export function applySourceCommandEdits(
  source: string,
  plan: SourceCommandPlan
): string | null {
  const edits = [...plan.edits].sort(
    (left, right) => right.startOffset - left.startOffset
  )
  let nextSource = source
  let previousStart = source.length + 1
  for (const edit of edits) {
    if (
      !Number.isSafeInteger(edit.startOffset) ||
      !Number.isSafeInteger(edit.endOffset) ||
      edit.startOffset < 0 ||
      edit.endOffset < edit.startOffset ||
      edit.endOffset > source.length ||
      edit.endOffset > previousStart
    ) {
      return null
    }
    nextSource =
      nextSource.slice(0, edit.startOffset) +
      edit.replacement +
      nextSource.slice(edit.endOffset)
    previousStart = edit.startOffset
  }
  if (
    !Number.isSafeInteger(plan.selectionStartOffset) ||
    !Number.isSafeInteger(plan.selectionEndOffset) ||
    plan.selectionStartOffset < 0 ||
    plan.selectionEndOffset < plan.selectionStartOffset ||
    plan.selectionEndOffset > nextSource.length
  ) {
    return null
  }
  return nextSource
}

export function transformSelectionForSourceCommand(
  selection: SourceSelection,
  plan: SourceCommandPlan
): SourceSelection {
  return {
    start: transformOffsetForSourceCommand(selection.start, plan),
    end: transformOffsetForSourceCommand(selection.end, plan)
  }
}

function transformOffsetForSourceCommand(
  offset: number,
  plan: SourceCommandPlan
): number {
  let delta = 0
  const edits = [...plan.edits].sort(
    (left, right) => left.startOffset - right.startOffset
  )
  for (const edit of edits) {
    if (offset < edit.startOffset) break
    if (offset < edit.endOffset) {
      return edit.startOffset + delta + Math.min(
        offset - edit.startOffset,
        edit.replacement.length
      )
    }
    delta += edit.replacement.length - (edit.endOffset - edit.startOffset)
  }
  return offset + delta
}
