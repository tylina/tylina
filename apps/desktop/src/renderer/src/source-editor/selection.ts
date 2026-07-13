import {
  applySourceEditorSelection,
  createSourceRangeForSelection,
  type EditorState,
  type SourceSelection
} from '../editor/state'

export function selectSourceEditorRange(
  state: EditorState,
  filePath: string,
  source: string,
  selection: SourceSelection
): EditorState {
  return applySourceEditorSelection(
    state,
    createSourceRangeForSelection({ source, mainFilePath: filePath, selection })
  )
}
