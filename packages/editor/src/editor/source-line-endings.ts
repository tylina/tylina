import type { SourceSelection } from './source-pane'
import { normalizeSourceLineEndings } from '@tylina/editor-host/source-line-endings'

export function normalizeSourceInsertionLineEndings({
  insert,
  lineEnding,
  startOffset,
  afterSelection
}: {
  insert: string
  lineEnding: string
  startOffset: number
  afterSelection: SourceSelection
}): {
  insert: string
  afterSelection: SourceSelection
} {
  const normalizedInsert = normalizeSourceLineEndings(insert, lineEnding)
  if (normalizedInsert === insert) {
    return { insert, afterSelection }
  }
  return {
    insert: normalizedInsert,
    afterSelection: {
      start: remapInsertionResultOffset({
        offset: afterSelection.start,
        startOffset,
        insert,
        lineEnding
      }),
      end: remapInsertionResultOffset({
        offset: afterSelection.end,
        startOffset,
        insert,
        lineEnding
      })
    }
  }
}

function remapInsertionResultOffset({
  offset,
  startOffset,
  insert,
  lineEnding
}: {
  offset: number
  startOffset: number
  insert: string
  lineEnding: string
}): number {
  if (offset <= startOffset) return offset
  const insertEnd = startOffset + insert.length
  if (offset >= insertEnd) {
    return offset + normalizeSourceLineEndings(insert, lineEnding).length - insert.length
  }
  return startOffset + normalizeSourceLineEndings(
    insert.slice(0, offset - startOffset),
    lineEnding
  ).length
}
