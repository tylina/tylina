import type { SourceRange } from '@tylina/document-intelligence'

interface DocumentSelectionClipboardProjection {
  exactSource: string
  plainText: string
}

const documentSelectionClipboardProjections =
  new WeakMap<SourceRange, DocumentSelectionClipboardProjection>()

export function registerDocumentSelectionClipboardProjection(
  range: SourceRange,
  exactSource: string,
  plainText: string
): void {
  documentSelectionClipboardProjections.set(range, { exactSource, plainText })
}

export function readDocumentSelectionClipboardProjection(
  range: SourceRange,
  exactSource: string
): string | null {
  const projection = documentSelectionClipboardProjections.get(range)
  return projection?.exactSource === exactSource ? projection.plainText : null
}
