import type { ContentInputFormat } from '@tylina/document-intelligence'

export type DocumentPasteStage =
  | 'started'
  | 'planned'
  | 'stale-before-apply'
  | 'missing-candidate'
  | 'applied'
  | 'rejected'
  | 'failed'

export interface DocumentPasteObservation {
  stage: DocumentPasteStage
  sourceRevision: number
  activeFormat?: ContentInputFormat
  resultStatus?: string
}

export type DocumentPasteObserver = (
  observation: DocumentPasteObservation
) => void

export function observeDocumentPaste(
  observation: DocumentPasteObservation
): void {
  try {
    window.__tylinaDocumentPasteObserver?.(observation)
  } catch {
    // Diagnostics must never change paste behavior.
  }
}
