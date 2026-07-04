import type { SourceRange } from '@tylina/document-intelligence'

import type { EditorState, RenderedSelectionBox } from './editor-state'

export interface SourceLensDraft {
  range: SourceRange
  value: string
  originalValue: string
  anchorBoxes: RenderedSelectionBox[]
  sourceRevision: number
  initialSelection?: SourceLensTextSelection
  commitOnEnter?: boolean
  triggerKind?: 'inline-math' | 'code' | 'reference'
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

function clampTextOffset(offset: number, length: number): number {
  return Math.max(0, Math.min(offset, length))
}
