import type {
  SourceRange,
  TableEditorInspection
} from '@tylina/document-intelligence'

import { registerDocumentSelectionClipboardProjection } from '../editor/selection-clipboard-projection'
import { isSameSourceRange } from '../editor/source-range'

export function registerSelectedTableClipboardProjection({
  inspection,
  selectedRange,
  source
}: {
  inspection: TableEditorInspection | null
  selectedRange: SourceRange | null
  source: string | undefined
}): void {
  if (
    inspection?.clipboardText === undefined ||
    !selectedRange ||
    source === undefined ||
    !isSameSourceRange(selectedRange, inspection.range ?? null)
  ) {
    return
  }
  const start = Math.min(selectedRange.start.offset, selectedRange.end.offset)
  const end = Math.max(selectedRange.start.offset, selectedRange.end.offset)
  registerDocumentSelectionClipboardProjection(
    selectedRange,
    source.slice(start, end),
    inspection.clipboardText
  )
}
