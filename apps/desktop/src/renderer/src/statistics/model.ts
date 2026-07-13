import type { TinymistCompileStatus } from '../source-editor/language-service/compile-status'

export interface DocumentStatistics {
  sessionDurationMs: number
  sourceLines: number
  pages: number
  words: number
  characters: number
  cjkCharacters: number
}

export function createDocumentStatistics({
  source,
  compileStatus,
  sessionStartedAt,
  now
}: {
  source: string
  compileStatus: TinymistCompileStatus
  sessionStartedAt: number
  now: number
}): DocumentStatistics | null {
  const wordsCount = compileStatus.wordsCount
  if (!wordsCount) return null
  return {
    sessionDurationMs: Math.max(0, now - sessionStartedAt),
    sourceLines: countSourceLines(source),
    pages: compileStatus.pageCount,
    words: wordsCount.words,
    characters: wordsCount.chars,
    cjkCharacters: wordsCount.cjkChars
  }
}

export function countSourceLines(source: string): number {
  let lines = 1
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (character === '\n') {
      lines += 1
    } else if (character === '\r') {
      lines += 1
      if (source[index + 1] === '\n') index += 1
    }
  }
  return lines
}

export function formatSessionDuration(durationMs: number): string {
  const totalMinutes = Math.floor(durationMs / 60_000)
  if (totalMinutes < 1) return '< 1 min'
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`
}
