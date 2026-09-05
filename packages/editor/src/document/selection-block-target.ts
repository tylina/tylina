import type { DocumentContext, SourceRange } from '@tylina/document-intelligence'

import { isSameSourceRange } from '../editor/source-range'
import type { DocumentContextChromeTarget } from './use-document-context-chrome'

export function createSelectionBlockTarget({
  context,
  selectedRange,
  boxes,
  sourceRevision,
  renderGeneration
}: {
  context: DocumentContext | null
  selectedRange: SourceRange | null
  boxes: DocumentContextChromeTarget['boxes']
  sourceRevision: number
  renderGeneration: number
}): DocumentContextChromeTarget | null {
  const structuralActions = context?.structuralActions
  if (
    !context ||
    !structuralActions ||
    !selectedRange ||
    boxes.length === 0 ||
    !isSameSourceRange(selectedRange, structuralActions.range)
  ) return null

  return {
    activation: 'selection',
    context: isSameSourceRange(context.range, structuralActions.range)
      ? context
      : { ...context, range: structuralActions.range },
    triggerRange: selectedRange,
    boxes,
    sourceRevision,
    renderGeneration
  }
}
