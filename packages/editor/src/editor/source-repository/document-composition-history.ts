import type { DocumentHistoryGroup } from './monaco-document-history'

type DocumentCompositionHistoryOperation =
  | { kind: 'typing'; text: string; group?: DocumentHistoryGroup }
  | { kind: 'standalone' }

export function createDocumentCompositionHistoryOperation(
  text: string,
  {
    historyGroup,
    continueTyping
  }: {
    historyGroup?: DocumentHistoryGroup
    continueTyping: boolean
  }
): DocumentCompositionHistoryOperation {
  if (historyGroup) {
    return { kind: 'typing', text, group: historyGroup }
  }
  return continueTyping
    ? { kind: 'typing', text }
    : { kind: 'standalone' }
}
