import {
  createSourceRangeForSelection,
  type EditorState
} from '../../src/editor/state'

export function createTestNodeRange(
  state: EditorState,
  source: string
): NonNullable<EditorState['selectedSourceRange']> {
  return createSourceRangeForSelection({
    source,
    mainFilePath: state.workspace.mainFilePath,
    selection: { start: 0, end: 5 }
  })!
}
