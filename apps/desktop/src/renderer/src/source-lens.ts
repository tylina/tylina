import type { SourceRange } from '@tylina/document-intelligence'

import { createSourceRangeForSelection } from './editor-state'
import type { EditorState, RenderedSelectionBox } from './editor-state'

export interface SourceLensDraft {
  range: SourceRange
  value: string
  originalValue: string
  anchorBoxes: RenderedSelectionBox[]
  sourceRevision: number
  initialSelection?: SourceLensTextSelection
  commitOnEnter?: boolean
  triggerKind?: 'inline-math' | 'code' | 'reference' | 'label'
}

export interface SourceLensTextSelection {
  start: number
  end: number
}

export function applySourceLensTextInput({
  value,
  selection,
  text
}: {
  value: string
  selection: SourceLensTextSelection
  text: string
}): { value: string; selection: SourceLensTextSelection } {
  const start = clampTextOffset(selection.start, value.length)
  const end = clampTextOffset(selection.end, value.length)
  const rangeStart = Math.min(start, end)
  const rangeEnd = Math.max(start, end)
  const nextValue = value.slice(0, rangeStart) + text + value.slice(rangeEnd)
  const nextOffset = rangeStart + text.length

  return {
    value: nextValue,
    selection: { start: nextOffset, end: nextOffset }
  }
}

export function createInlineMathTriggerSourceLensDraft(
  state: EditorState
): SourceLensDraft | null {
  return createTextCaretTriggerSourceLensDraft(state, {
    value: '$$',
    initialSelection: { start: 1, end: 1 },
    triggerKind: 'inline-math'
  })
}

export function createCodeTriggerSourceLensDraft(state: EditorState): SourceLensDraft | null {
  return createTextCaretTriggerSourceLensDraft(state, {
    value: '#',
    initialSelection: { start: 1, end: 1 },
    triggerKind: 'code'
  })
}

export function createReferenceTriggerSourceLensDraft(state: EditorState): SourceLensDraft | null {
  return createTextCaretTriggerSourceLensDraft(state, {
    value: '@',
    initialSelection: { start: 1, end: 1 },
    triggerKind: 'reference'
  })
}

export function createLabelTriggerSourceLensDraft(state: EditorState): SourceLensDraft | null {
  if (
    state.mode !== 'document' ||
    state.compileStatus !== 'success' ||
    !state.selectedSourceRange ||
    state.selectedSourceRange.filePath !== state.workspace.mainFilePath
  ) {
    return null
  }

  if (!isCollapsedSourceRange(state.selectedSourceRange)) {
    return createSelectionLabelTriggerSourceLensDraft(state)
  }

  if (!isHeadingLineCaret(state.source, state.selectedSourceRange.start.offset)) {
    return null
  }

  return createTextCaretTriggerSourceLensDraft(state, {
    value: '<>',
    initialSelection: { start: 1, end: 1 },
    triggerKind: 'label'
  })
}

function createTextCaretTriggerSourceLensDraft(
  state: EditorState,
  {
    value,
    initialSelection,
    triggerKind
  }: {
    value: string
    initialSelection: SourceLensTextSelection
    triggerKind: NonNullable<SourceLensDraft['triggerKind']>
  }
): SourceLensDraft | null {
  if (
    state.mode !== 'document' ||
    state.compileStatus !== 'success' ||
    !state.selectedSourceRange ||
    !isCollapsedSourceRange(state.selectedSourceRange)
  ) {
    return null
  }

  const caretPosition = state.selectedRenderedPositions.find(
    (position) => position.kind === 'text'
  )
  if (!caretPosition) {
    return null
  }

  return {
    range: state.selectedSourceRange,
    value,
    originalValue: '',
    anchorBoxes: [
      {
        pageIndex: caretPosition.pageIndex,
        x: caretPosition.x,
        y: caretPosition.y,
        width: 2,
        height: caretPosition.height
      }
    ],
    sourceRevision: state.workspace.sourceRevision,
    initialSelection,
    commitOnEnter: true,
    triggerKind
  }
}

function isCollapsedSourceRange(range: SourceRange): boolean {
  return range.start.offset === range.end.offset
}

function createSelectionLabelTriggerSourceLensDraft(
  state: EditorState
): SourceLensDraft | null {
  if (!state.selectedSourceRange || state.selectedRenderedSelectionBoxes.length === 0) {
    return null
  }

  const insertionOffset = Math.max(
    state.selectedSourceRange.start.offset,
    state.selectedSourceRange.end.offset
  )
  const range = createSourceRangeForSelection({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    selection: { start: insertionOffset, end: insertionOffset }
  })
  if (!range) {
    return null
  }

  return {
    range,
    value: '<>',
    originalValue: '',
    anchorBoxes: state.selectedRenderedSelectionBoxes.map((box) => ({ ...box })),
    sourceRevision: state.workspace.sourceRevision,
    initialSelection: { start: 1, end: 1 },
    commitOnEnter: true,
    triggerKind: 'label'
  }
}

function isHeadingLineCaret(source: string, offset: number): boolean {
  const lineStart = source.lastIndexOf('\n', Math.max(0, offset - 1)) + 1
  const lineEndIndex = source.indexOf('\n', offset)
  const lineEnd = lineEndIndex === -1 ? source.length : lineEndIndex
  const line = source.slice(lineStart, lineEnd)
  const beforeCaret = source.slice(lineStart, offset)
  const afterCaret = source.slice(offset, lineEnd)

  return (
    /^=+\s+\S/.test(line) &&
    /^=+\s+.*\S\s*$/.test(beforeCaret) &&
    afterCaret.trim().length === 0
  )
}

function clampTextOffset(offset: number, length: number): number {
  return Math.max(0, Math.min(offset, length))
}
