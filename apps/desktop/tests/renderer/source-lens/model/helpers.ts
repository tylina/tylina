import type { EditorState } from '../../../../../../packages/editor/src/editor/state'
import { readWorkspaceMainSource } from '../../../../../../packages/editor/src/editor/workspace-source'

export function createSourceRangeForOffsets(
  state: EditorState,
  startOffset: number,
  endOffset = startOffset
): NonNullable<EditorState['selectedSourceRange']> {
  return {
    filePath: state.workspace.mainFilePath,
    start: createSourcePositionForOffset(state, startOffset),
    end: createSourcePositionForOffset(state, endOffset)
  }
}

function createSourcePositionForOffset(
  state: EditorState,
  offset: number
): NonNullable<EditorState['selectedSourceRange']>['start'] {
  const sourceBeforeOffset = readWorkspaceMainSource(state.workspace).slice(0, offset)
  const lines = sourceBeforeOffset.split('\n')

  return {
    path: state.workspace.mainFilePath,
    offset,
    line: lines.length - 1,
    column: lines.at(-1)?.length ?? 0
  }
}
