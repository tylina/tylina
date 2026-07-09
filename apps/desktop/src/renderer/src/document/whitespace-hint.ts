import type { SourceRange } from '@tylina/document-intelligence'

export interface DocumentWhitespaceHint {
  kind: 'spaces' | 'blank-lines'
  count: number
  label: string
}

export interface DocumentWhitespaceHintState {
  mode: 'document' | 'source' | 'split'
  activeEditingSurface: 'document' | 'source'
  source: string
  workspace: {
    mainFilePath: string
  }
  selectedSourceRange: SourceRange | null
}

export function createDocumentWhitespaceHint(
  state: DocumentWhitespaceHintState
): DocumentWhitespaceHint | null {
  if (!isDocumentEditingSurfaceActive(state)) {
    return null
  }

  const selection = createSourceSelectionForRange({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    selectedSourceRange: state.selectedSourceRange
  })
  if (!selection || selection.start !== selection.end) {
    return null
  }

  const offset = selection.start
  const spaces = countTrailingSpacesOnCurrentLine(state.source, offset)
  if (spaces >= 2) {
    return {
      kind: 'spaces',
      count: spaces,
      label: `${spaces}␣`
    }
  }

  const blankLines = countBlankLinesBeforeDocumentCaret(state.source, offset)
  if (blankLines >= 1) {
    return {
      kind: 'blank-lines',
      count: blankLines,
      label: blankLines === 1 ? '↵' : `${blankLines}↵`
    }
  }

  return null
}

function isDocumentEditingSurfaceActive(state: DocumentWhitespaceHintState): boolean {
  return (
    state.mode === 'document' ||
    (state.mode === 'split' && state.activeEditingSurface === 'document')
  )
}

function createSourceSelectionForRange({
  source,
  mainFilePath,
  selectedSourceRange
}: {
  source: string
  mainFilePath: string
  selectedSourceRange: SourceRange | null
}): { start: number; end: number } | null {
  if (!selectedSourceRange) {
    return null
  }

  if (
    selectedSourceRange.filePath !== mainFilePath ||
    selectedSourceRange.start.path !== mainFilePath ||
    selectedSourceRange.end.path !== mainFilePath
  ) {
    return null
  }

  const start = selectedSourceRange.start.offset
  const end = selectedSourceRange.end.offset
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    end > source.length
  ) {
    return null
  }

  return { start, end }
}

function countTrailingSpacesOnCurrentLine(source: string, offset: number): number {
  let count = 0
  let cursor = offset
  const currentLineStart = lineStartOffset(source, offset)

  while (cursor > currentLineStart) {
    const previousOffset = previousSourceOffset(source, cursor)
    if (source.slice(previousOffset, cursor) !== ' ') {
      break
    }

    count += 1
    cursor = previousOffset
  }

  return count
}

function countBlankLinesBeforeDocumentCaret(source: string, offset: number): number {
  const currentLineStart = lineStartOffset(source, offset)
  const currentLineEnd = lineEndOffset(source, offset)
  const currentLineBeforeCaret = source.slice(currentLineStart, offset)
  const currentLineAfterCaret = source.slice(offset, currentLineEnd)

  if (currentLineBeforeCaret.trim().length > 0) {
    return 0
  }

  let count = 0
  if (
    (currentLineStart > 0 || source.length === 0) &&
    currentLineAfterCaret.trim().length === 0
  ) {
    count += 1
  }

  let cursor = currentLineStart
  while (cursor > 0) {
    const previousLineEnd = cursor - 1
    const previousLineStart =
      previousLineEnd === 0 ? 0 : lineStartOffset(source, previousLineEnd)
    const previousLine = source.slice(previousLineStart, previousLineEnd)

    if (previousLine.trim().length > 0) {
      break
    }

    count += 1
    cursor = previousLineStart
  }

  return count
}

function previousSourceOffset(source: string, offset: number): number {
  return Math.max(0, offset - ([...source.slice(0, offset)].at(-1)?.length ?? 1))
}

function lineStartOffset(source: string, offset: number): number {
  return source.lastIndexOf('\n', Math.max(0, offset - 1)) + 1
}

function lineEndOffset(source: string, offset: number): number {
  const lineEnd = source.indexOf('\n', offset)
  return lineEnd === -1 ? source.length : lineEnd
}
