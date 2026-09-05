import type { SourceSelection } from '../source-pane'
import {
  nextSourceOffset,
  previousDocumentWordBoundaryOffset,
  previousSourceOffset
} from '../source-text'
import type {
  DocumentDeletionDirection,
  DocumentDeletionGranularity
} from '../types'

export interface DocumentSourceDeletionEdit {
  start: number
  end: number
}

export function createDocumentSourceDeletionEdit({
  source,
  selection,
  direction,
  granularity
}: {
  source: string
  selection: SourceSelection
  direction: DocumentDeletionDirection
  granularity: DocumentDeletionGranularity
}): DocumentSourceDeletionEdit | null {
  if (selection.start !== selection.end) {
    return { start: selection.start, end: selection.end }
  }

  if (direction === 'backspace') {
    if (selection.start === 0) return null
    return {
      start:
        granularity === 'word'
          ? previousDocumentWordBoundaryOffset(source, selection.start)
          : previousSourceOffset(source, selection.start),
      end: selection.end
    }
  }

  if (selection.end === source.length) return null
  return {
    start: selection.start,
    end: nextSourceOffset(source, selection.end)
  }
}
