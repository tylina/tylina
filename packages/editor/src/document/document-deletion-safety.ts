import {
  createSourceRangeForSelection,
  type EditorState,
  type RenderedSelectionBox
} from '../editor/state'
import { lineEndOffset, lineStartOffset } from '../editor/source-text'
import type {
  DocumentSourceDeletionEdit
} from '../editor/source-repository/document-source-deletion'
import type { SourceLensDraft } from '../source-lens/model'

export function createDocumentDeletionFailureLensDraft({
  state,
  edit
}: {
  state: EditorState
  edit: DocumentSourceDeletionEdit
}): SourceLensDraft | null {
  const selectedRange = state.selectedSourceRange
  const filePath = selectedRange?.filePath
  const source = filePath ? state.workspace.files[filePath]?.contents : undefined
  if (!selectedRange || !filePath || source === undefined) return null

  const hasExpandedSelection =
    selectedRange.start.offset !== selectedRange.end.offset
  const selection = hasExpandedSelection
    ? { start: edit.start, end: edit.end }
    : {
        start: lineStartOffset(source, edit.start),
        end: lineEndOffset(source, edit.end)
      }
  const range = createSourceRangeForSelection({
    source,
    mainFilePath: filePath,
    selection
  })
  if (!range) return null

  const value = source.slice(selection.start, selection.end)
  const caretOffset = Math.max(
    0,
    Math.min(selectedRange.start.offset - selection.start, value.length)
  )

  return {
    range,
    value,
    originalValue: value,
    anchorBoxes: documentDeletionFallbackAnchorBoxes(state),
    sourceRevision: state.workspace.sourceRevision,
    languageVersion: 1,
    initialSelection: hasExpandedSelection
      ? { start: 0, end: value.length }
      : { start: caretOffset, end: caretOffset }
  }
}

function documentDeletionFallbackAnchorBoxes(
  state: EditorState
): RenderedSelectionBox[] {
  if (state.selectedRenderedSelectionBoxes.length > 0) {
    return state.selectedRenderedSelectionBoxes.map((box) => ({ ...box }))
  }

  return state.selectedRenderedPositions.map((position) => ({
    pageIndex: position.pageIndex,
    x: position.x,
    y: position.y,
    width: 2,
    height: position.height
  }))
}
