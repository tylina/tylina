import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'

export interface TinymistWordsCount {
  words: number
  chars: number
  spaces: number
  cjkChars: number
}

export interface TinymistCompileStatus {
  status: 'compiling' | 'compileSuccess' | 'compileError'
  path: string
  pageCount: number
  wordsCount: TinymistWordsCount | null
}

export function parseTinymistCompileStatusNotification(
  notification: SourceEditorLanguageServiceServerNotification
): TinymistCompileStatus | null {
  if (notification.method !== 'tinymist/compileStatus' || !isRecord(notification.params)) {
    return null
  }
  const { status, path, pageCount, wordsCount } = notification.params
  if (
    !isCompileStatus(status) ||
    typeof path !== 'string' ||
    !isNonNegativeInteger(pageCount) ||
    (wordsCount !== null && wordsCount !== undefined && !isWordsCount(wordsCount))
  ) {
    return null
  }
  return {
    status,
    path,
    pageCount,
    wordsCount: wordsCount === null || wordsCount === undefined ? null : wordsCount
  }
}

function isCompileStatus(value: unknown): value is TinymistCompileStatus['status'] {
  return value === 'compiling' || value === 'compileSuccess' || value === 'compileError'
}

function isWordsCount(value: unknown): value is TinymistWordsCount {
  return isRecord(value) &&
    isNonNegativeInteger(value.words) &&
    isNonNegativeInteger(value.chars) &&
    isNonNegativeInteger(value.spaces) &&
    isNonNegativeInteger(value.cjkChars)
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
