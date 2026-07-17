import type {
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'

import {
  createSourceRangeForSelection,
  type EditorState,
  type RenderedSelectionBox
} from '../editor/state'
import { lineEndOffset, lineStartOffset } from '../editor/source-text'
import type { DocumentSourceDeletionEdit } from '../editor/source-repository/document-source-deletion'
import type { SourceLensDraft } from '../source-lens/model'

export function createDocumentDeletionValidationWorkspace({
  workspace,
  filePath,
  edit
}: {
  workspace: WorkspaceState
  filePath: string
  edit: DocumentSourceDeletionEdit
}): WorkspaceState | null {
  const file = workspace.files[filePath]
  if (!file || edit.start < 0 || edit.end < edit.start || edit.end > file.contents.length) {
    return null
  }

  return {
    ...workspace,
    files: {
      ...workspace.files,
      [filePath]: {
        ...file,
        contents: file.contents.slice(0, edit.start) + file.contents.slice(edit.end)
      }
    },
    sourceRevision: workspace.sourceRevision + 1
  }
}

export function createDocumentDeletionFailureLensDraft({
  state,
  edit,
  anchorBoxes
}: {
  state: EditorState
  edit: DocumentSourceDeletionEdit
  anchorBoxes: RenderedSelectionBox[]
}): SourceLensDraft | null {
  const selectedRange = state.selectedSourceRange
  const filePath = selectedRange?.filePath
  const source = filePath ? state.workspace.files[filePath]?.contents : undefined
  if (!selectedRange || !filePath || source === undefined) return null

  const hasExpandedSelection = selectedRange.start.offset !== selectedRange.end.offset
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
    anchorBoxes: anchorBoxes.map((box) => ({ ...box })),
    sourceRevision: state.workspace.sourceRevision,
    languageVersion: 1,
    initialSelection: hasExpandedSelection
      ? { start: 0, end: value.length }
      : { start: caretOffset, end: caretOffset }
  }
}

export function createDocumentDeletionFallbackAnchorBoxes(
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

export function sourceRangeForDocumentDeletionFailure({
  state,
  edit
}: {
  state: EditorState
  edit: DocumentSourceDeletionEdit
}): SourceRange | null {
  return createDocumentDeletionFailureLensDraft({ state, edit, anchorBoxes: [] })?.range ?? null
}
