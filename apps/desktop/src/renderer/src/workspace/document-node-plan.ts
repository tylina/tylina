import type { SourceCommandPlan } from '@tylina/document-intelligence'

export function applyDocumentNodePlan(
  source: string,
  plan: SourceCommandPlan
): string | null {
  if (
    !Number.isInteger(plan.selectionStartOffset) ||
    !Number.isInteger(plan.selectionEndOffset)
  ) return null
  let nextSource = source
  let nextEditBoundary = source.length
  for (const edit of [...plan.edits].sort((left, right) => right.startOffset - left.startOffset)) {
    if (
      !Number.isInteger(edit.startOffset) ||
      !Number.isInteger(edit.endOffset) ||
      edit.startOffset < 0 ||
      edit.endOffset < edit.startOffset ||
      edit.endOffset > nextEditBoundary
    ) return null
    nextSource =
      nextSource.slice(0, edit.startOffset) +
      edit.replacement +
      nextSource.slice(edit.endOffset)
    nextEditBoundary = edit.startOffset
  }
  if (
    plan.selectionStartOffset < 0 ||
    plan.selectionEndOffset < plan.selectionStartOffset ||
    plan.selectionEndOffset > nextSource.length
  ) return null
  return nextSource
}
