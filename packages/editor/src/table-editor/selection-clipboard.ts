import type {
  DocumentSelectionLadderRange,
  SourceRange,
  TableEditorInspection
} from '@tylina/document-intelligence'

import { isSameSourceRange } from '../editor/source-range'

export function createSelectedTableClipboardRange({
  inspection,
  selectedRange
}: {
  inspection: TableEditorInspection | null
  selectedRange: SourceRange | null
}): DocumentSelectionLadderRange | null {
  if (
    inspection?.clipboardText === undefined ||
    !selectedRange ||
    !isSameSourceRange(selectedRange, inspection.range ?? null)
  ) {
    return null
  }
  return {
    ...selectedRange,
    clipboardText: inspection.clipboardText
  }
}
