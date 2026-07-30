import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceLensTextSelection } from '../model'

export function seedSourceLensInitialHistory({
  model,
  initialValue,
  initialSelection,
  value,
  selection
}: {
  model: monaco.editor.ITextModel
  initialValue: string | undefined
  initialSelection: SourceLensTextSelection | undefined
  value: string
  selection: SourceLensTextSelection | undefined
}): void {
  if (initialValue === undefined || initialValue === value) return
  if (model.getValue() !== initialValue) {
    throw new Error('Source Lens initial history does not match the Monaco model')
  }
  model.pushStackElement()
  model.pushEditOperations(
    initialSelection
      ? [createSelection(initialValue, initialSelection)]
      : null,
    [{
      range: model.getFullModelRange(),
      text: value,
      forceMoveMarkers: true
    }],
    () => selection ? [createSelection(value, selection)] : null
  )
  model.pushStackElement()
}

function createSelection(
  value: string,
  selection: SourceLensTextSelection
): monaco.Selection {
  const start = positionForTextOffset(value, selection.start)
  const end = positionForTextOffset(value, selection.end)
  return new monaco.Selection(
    start.lineNumber,
    start.column,
    end.lineNumber,
    end.column
  )
}

function positionForTextOffset(
  value: string,
  offset: number
): { lineNumber: number; column: number } {
  const prefix = value.slice(0, clampOffset(offset, value.length))
  const lines = prefix.split('\n')
  return {
    lineNumber: lines.length,
    column: (lines.at(-1)?.length ?? 0) + 1
  }
}

function clampOffset(offset: number, length: number): number {
  return Math.max(0, Math.min(offset, length))
}
