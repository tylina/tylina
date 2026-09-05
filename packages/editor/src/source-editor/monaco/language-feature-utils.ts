import type {
  MonacoCompletionRange,
  MonacoMarkdownString,
  MonacoPosition
} from './language-feature-types'

export function createMonacoRangeFromLspRange(
  range: unknown
): MonacoCompletionRange | null {
  if (!isRecord(range) || !isRecord(range.start) || !isRecord(range.end)) {
    return null
  }

  if (
    typeof range.start.line !== 'number' ||
    typeof range.start.character !== 'number' ||
    typeof range.end.line !== 'number' ||
    typeof range.end.character !== 'number'
  ) {
    return null
  }

  return {
    startLineNumber: range.start.line + 1,
    startColumn: range.start.character + 1,
    endLineNumber: range.end.line + 1,
    endColumn: range.end.character + 1
  }
}

export function createMonacoPositionFromLspPosition(
  position: unknown
): MonacoPosition | null {
  if (!isRecord(position)) {
    return null
  }

  if (
    typeof position.line !== 'number' ||
    !Number.isInteger(position.line) ||
    position.line < 0 ||
    typeof position.character !== 'number' ||
    !Number.isInteger(position.character) ||
    position.character < 0
  ) {
    return null
  }

  return {
    lineNumber: position.line + 1,
    column: position.character + 1
  }
}

export function createMarkdownString(value: unknown): MonacoMarkdownString | null {
  if (typeof value === 'string') {
    return value.length > 0 ? { value } : null
  }

  if (!isRecord(value)) {
    return null
  }

  if (typeof value.value === 'string') {
    if (typeof value.language === 'string' && value.language.length > 0) {
      return {
        value: `\`\`\`${value.language}\n${value.value}\n\`\`\``
      }
    }
    return value.value.length > 0 ? { value: value.value } : null
  }

  return null
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
