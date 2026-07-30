import type { SourceCommandPlan } from '@tylina/document-intelligence'
import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

export function createTabIndentPlan(
  model: monaco.editor.ITextModel,
  startOffset: number,
  endOffset: number,
  indent: boolean
): SourceCommandPlan | null {
  const source = model.getValue()
  if (startOffset < 0 || endOffset < startOffset || endOffset > source.length) {
    return null
  }
  if (indent && startOffset === endOffset) {
    const position = model.getPositionAt(startOffset)
    const width = 2 - ((position.column - 1) % 2)
    return {
      edits: [{
        startOffset,
        endOffset,
        replacement: ' '.repeat(width)
      }],
      selectionStartOffset: startOffset + width,
      selectionEndOffset: startOffset + width
    }
  }

  return createLineIndentPlan(model, startOffset, endOffset, indent)
}

export function createLineIndentPlan(
  model: monaco.editor.ITextModel,
  startOffset: number,
  endOffset: number,
  indent: boolean
): SourceCommandPlan | null {
  const source = model.getValue()
  if (startOffset < 0 || endOffset < startOffset || endOffset > source.length) {
    return null
  }
  const startLine = model.getPositionAt(startOffset).lineNumber
  const endPosition = model.getPositionAt(endOffset)
  const endLine = endOffset > startOffset && endPosition.column === 1
    ? Math.max(startLine, endPosition.lineNumber - 1)
    : endPosition.lineNumber
  const edits: SourceCommandPlan['edits'] = []
  for (let lineNumber = startLine; lineNumber <= endLine; lineNumber += 1) {
    const lineStart = model.getOffsetAt({ lineNumber, column: 1 })
    if (indent) {
      edits.push({ startOffset: lineStart, endOffset: lineStart, replacement: '  ' })
      continue
    }
    const line = model.getLineContent(lineNumber)
    const remove = line.startsWith('\t')
      ? 1
      : line.startsWith('  ')
        ? 2
        : line.startsWith(' ')
          ? 1
          : 0
    if (remove > 0) {
      edits.push({ startOffset: lineStart, endOffset: lineStart + remove, replacement: '' })
    }
  }
  if (edits.length === 0) return null
  const collapsed = startOffset === endOffset
  return {
    edits,
    selectionStartOffset: transformOffsetForSourceCommandEdits(
      startOffset,
      edits,
      collapsed ? 'right' : 'left'
    ),
    selectionEndOffset: transformOffsetForSourceCommandEdits(
      endOffset,
      edits,
      'right'
    )
  }
}

export function transformOffsetForSourceCommandEdits(
  offset: number,
  edits: SourceCommandPlan['edits'],
  affinity: 'left' | 'right'
): number {
  let delta = 0
  for (const edit of [...edits].sort((left, right) =>
    left.startOffset - right.startOffset
  )) {
    if (
      offset < edit.startOffset ||
      (offset === edit.startOffset && (affinity === 'left' || edit.endOffset > edit.startOffset))
    ) break
    if (offset <= edit.endOffset) {
      return edit.startOffset + delta + (
        offset === edit.endOffset
          ? edit.replacement.length
          : Math.min(offset - edit.startOffset, edit.replacement.length)
      )
    }
    delta += edit.replacement.length - (edit.endOffset - edit.startOffset)
  }
  return offset + delta
}
