import type { SourceRange } from '@tylina/document-intelligence'

import type { SourceEditorSelection } from '../source-editor/model'

export interface SymbolInsertionTarget {
  filePath: string
  startOffset: number
  endOffset: number
}

export function createSymbolInsertionTarget({
  activeSurface,
  hasActiveSourceLens = false,
  sourceFilePath,
  sourceSelection,
  documentRange
}: {
  activeSurface: 'document' | 'source' | 'prefix'
  hasActiveSourceLens?: boolean
  sourceFilePath: string
  sourceSelection: SourceEditorSelection | null
  documentRange: SourceRange | null
}): SymbolInsertionTarget | null {
  if (hasActiveSourceLens) {
    return null
  }
  if (activeSurface === 'source') {
    return {
      filePath: sourceFilePath,
      startOffset: sourceSelection?.start ?? 0,
      endOffset: sourceSelection?.end ?? 0
    }
  }
  if (!documentRange) {
    return null
  }
  return {
    filePath: documentRange.filePath,
    startOffset: documentRange.start.offset,
    endOffset: documentRange.end.offset
  }
}
