import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

export interface MonacoHistoryTextChange {
  oldPosition: number
  oldEnd: number
  oldText: string
  newPosition: number
  newEnd: number
  newText: string
}

/** Native history stores UTF-16 offsets, which can fall inside a newly joined CRLF.
 * Expand such edits to model-valid boundaries, retaining the unchanged characters.
 * Merge overlapping envelopes so a multi-cursor history action stays one operation.
 */
export function createMonacoHistoryRanges(model: monaco.editor.ITextModel,
  changes: readonly MonacoHistoryTextChange[], undo: boolean): monaco.editor.IIdentifiedSingleEditOperation[] {
  const edits = changes.map((change) => {
    const start = undo ? change.newPosition : change.oldPosition
    const end = undo ? change.newEnd : change.oldEnd
    const from = model.validatePosition(model.getPositionAt(start))
    let to = model.validatePosition(model.getPositionAt(end))
    if (model.getOffsetAt(to) < end) to = model.validatePosition(model.getPositionAt(end + 1))
    return { start, end, text: undo ? change.oldText : change.newText,
      from: model.getOffsetAt(from), to: model.getOffsetAt(to), range: monaco.Range.fromPositions(from, to) }
  })
  if (edits.every((edit) => edit.from === edit.start && edit.to === edit.end)) {
    return edits.map(({ range, text }) => ({ range, text }))
  }
  edits.sort((a, b) => a.start - b.start || a.end - b.end)
  const result: monaco.editor.IIdentifiedSingleEditOperation[] = []
  for (let index = 0; index < edits.length;) {
    const first = edits[index]!
    let limit = index + 1
    let end = first.to
    while (limit < edits.length && edits[limit]!.from <= end) {
      end = Math.max(end, edits[limit]!.to)
      limit++
    }
    const range = monaco.Range.fromPositions(model.getPositionAt(first.from), model.getPositionAt(end))
    const current = model.getValueInRange(range)
    const parts: string[] = []
    let offset = first.from
    for (const edit of edits.slice(index, limit)) {
      parts.push(current.slice(offset - first.from, edit.start - first.from), edit.text)
      offset = edit.end
    }
    parts.push(current.slice(offset - first.from))
    result.push({ range, text: parts.join('') })
    index = limit
  }
  return result
}
