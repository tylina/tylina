import { createChangedHistoryLineRange, splitHistoryLines } from '@tylina/editor-host/workspace-history'

const DIFF_CONTEXT_LINES = 3
const DIFF_CHANGED_LINE_LIMIT = 160

export interface SourceDiffLine {
  kind: 'context' | 'added' | 'removed' | 'omitted'
  text: string
  previousLine: number | null
  currentLine: number | null
}

export function createSourceDiffLines(
  previousText: string,
  currentText: string,
  { fullFile = false }: { fullFile?: boolean } = {}
): SourceDiffLine[] {
  const previousLines = splitHistoryLines(previousText)
  const currentLines = splitHistoryLines(currentText)
  const range = createChangedHistoryLineRange(previousLines, currentLines)
  const prefixStart = fullFile
    ? 0
    : Math.max(0, range.previousStart - DIFF_CONTEXT_LINES)
  const suffixLength = fullFile
    ? Math.max(
        previousLines.length - range.previousEnd,
        currentLines.length - range.currentEnd
      )
    : Math.min(
        DIFF_CONTEXT_LINES,
        previousLines.length - range.previousEnd,
        currentLines.length - range.currentEnd
      )
  const lines: SourceDiffLine[] = []

  for (let index = prefixStart; index < range.previousStart; index += 1) {
    lines.push(contextLine(previousLines[index] ?? '', index, index))
  }
  appendChangedLines({
    target: lines,
    kind: 'removed',
    lines: previousLines,
    start: range.previousStart,
    end: range.previousEnd,
    otherLine: range.currentStart,
    lineLimit: fullFile ? Number.POSITIVE_INFINITY : DIFF_CHANGED_LINE_LIMIT
  })
  appendChangedLines({
    target: lines,
    kind: 'added',
    lines: currentLines,
    start: range.currentStart,
    end: range.currentEnd,
    otherLine: range.previousStart,
    lineLimit: fullFile ? Number.POSITIVE_INFINITY : DIFF_CHANGED_LINE_LIMIT
  })
  for (let offset = 0; offset < suffixLength; offset += 1) {
    lines.push(contextLine(
      currentLines[range.currentEnd + offset] ??
        previousLines[range.previousEnd + offset] ??
        '',
      range.previousEnd + offset,
      range.currentEnd + offset
    ))
  }
  return lines
}

function appendChangedLines({
  target,
  kind,
  lines,
  start,
  end,
  otherLine,
  lineLimit
}: {
  target: SourceDiffLine[]
  kind: 'added' | 'removed'
  lines: readonly string[]
  start: number
  end: number
  otherLine: number
  lineLimit: number
}): void {
  const visibleEnd = Math.min(end, start + lineLimit)
  for (let index = start; index < visibleEnd; index += 1) {
    target.push({
      kind,
      text: lines[index] ?? '',
      previousLine: kind === 'removed' ? index + 1 : null,
      currentLine: kind === 'added' ? index + 1 : null
    })
  }
  if (visibleEnd < end) {
    target.push({
      kind: 'omitted',
      text: `${end - visibleEnd} lines omitted`,
      previousLine: kind === 'removed' ? visibleEnd + 1 : otherLine + 1,
      currentLine: kind === 'added' ? visibleEnd + 1 : otherLine + 1
    })
  }
}

function contextLine(
  text: string,
  previousIndex: number,
  currentIndex: number
): SourceDiffLine {
  return {
    kind: 'context',
    text,
    previousLine: previousIndex + 1,
    currentLine: currentIndex + 1
  }
}
