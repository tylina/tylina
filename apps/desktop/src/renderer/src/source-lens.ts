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
  triggerKind?: 'inline-math'
}

export interface SourceLensTextSelection {
  start: number
  end: number
}

export function createInlineMathTriggerSourceLensDraft(
  state: EditorState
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
    value: '$$',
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
    initialSelection: { start: 1, end: 1 },
    commitOnEnter: true,
    triggerKind: 'inline-math'
  }
}

function isCollapsedSourceRange(range: SourceRange): boolean {
  return range.start.offset === range.end.offset
}
