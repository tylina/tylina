import type { SourceRange } from '@tylina/document-intelligence'

import type { SourceEditorSelection } from '../source-editor/model'

export interface SourceInsertionTarget {
  filePath: string
  startOffset: number
  endOffset: number
}

export function createSourceInsertionTarget({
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
}): SourceInsertionTarget | null {
  if (hasActiveSourceLens) return null
  if (activeSurface === 'source') {
    if (!sourceSelection) return null
    return {
      filePath: sourceFilePath,
      startOffset: sourceSelection.start,
      endOffset: sourceSelection.end
    }
  }
  if (!documentRange) return null
  return {
    filePath: documentRange.filePath,
    startOffset: documentRange.start.offset,
    endOffset: documentRange.end.offset
  }
}
