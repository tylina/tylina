import { diffArrays } from 'diff'

const CONTEXT_LINES = 3
const TEXT_LIMIT = 2 * 1024 * 1024
const LINE_LIMIT = 50_000

export interface SourceDiffLine {
  kind: 'context' | 'added' | 'removed' | 'omitted' | 'unavailable'
  text: string
  previousLine: number | null
  currentLine: number | null
  omittedLines?: number
  ending?: 'none' | 'crlf'
}

/** A read-only line comparison. Source bytes, whitespace and line endings remain exact. */
export function createSourceDiffLines(
  previousText: string,
  currentText: string,
  { fullFile = false }: { fullFile?: boolean } = {}
): SourceDiffLine[] {
  const unavailable: SourceDiffLine[] = [{ kind: 'unavailable', text: '', previousLine: null, currentLine: null }]
  if (previousText.length > TEXT_LIMIT || currentText.length > TEXT_LIMIT) return unavailable
  const before = tokenize(previousText), after = tokenize(currentText)
  if (!before || !after || before.length + after.length > LINE_LIMIT) return unavailable
  // Myers comparison with explicit limits; never label a coarse replacement as an exact diff.
  const changes = !before.length ? [{ value: after, added: true, removed: false }]
    : !after.length ? [{ value: before, removed: true, added: false }]
    : diffArrays(before, after, { timeout: 40, maxEditLength: 4000 })
  if (!changes) return unavailable
  const result: SourceDiffLine[] = []
  let previous = 1, current = 1
  for (let index = 0; index < changes.length; index++) {
    const change = changes[index]
    const kind = change.added ? 'added' : change.removed ? 'removed' : 'context'
    const rows = change.value
    const append = (start: number, end: number) => {
      for (let offset = start; offset < end; offset++) {
        const raw = rows[offset]
        const ending = raw.endsWith('\r\n') ? 'crlf' : raw.endsWith('\n') ? undefined : 'none'
        const text = raw.endsWith('\r\n') ? raw.slice(0, -2) : raw.endsWith('\n') ? raw.slice(0, -1) : raw
        result.push({ kind, text, previousLine: kind === 'added' ? null : previous + offset,
          currentLine: kind === 'removed' ? null : current + offset,
          ...(ending ? { ending } : {}) })
      }
    }
    const head = index > 0 || changes.length === 1 ? Math.min(CONTEXT_LINES, rows.length) : 0
    const tail = index < changes.length - 1 ? Math.min(CONTEXT_LINES, rows.length - head) : 0
    if (kind === 'context' && !fullFile && rows.length > head + tail) {
      append(0, head)
      result.push({ kind: 'omitted', text: '', previousLine: previous + head, currentLine: current + head,
        omittedLines: rows.length - head - tail })
      append(rows.length - tail, rows.length)
    } else append(0, rows.length)
    if (!change.added) previous += rows.length
    if (!change.removed) current += rows.length
  }
  return result
}

function tokenize(text: string): string[] | null {
  const lines: string[] = []
  let start = 0
  while (start < text.length) {
    if (lines.length === LINE_LIMIT) return null
    const newline = text.indexOf('\n', start)
    const end = newline === -1 ? text.length : newline + 1
    lines.push(text.slice(start, end))
    start = end
  }
  return lines
}
