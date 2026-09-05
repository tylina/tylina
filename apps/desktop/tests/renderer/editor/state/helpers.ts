import {
  applyRenderedSvgPages,
  type EditorState
} from '../../../../../../packages/editor/src/editor/state'
import { readWorkspaceMainSource } from '../../../../../../packages/editor/src/editor/workspace-source'

export function readEditorMainSource(state: EditorState): string {
  return readWorkspaceMainSource(state.workspace)
}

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

export function createSourceRangeForFileOffsets(
  source: string,
  filePath: string,
  startOffset: number,
  endOffset = startOffset
): NonNullable<EditorState['selectedSourceRange']> {
  return {
    filePath,
    start: createSourcePositionForFileOffset(source, filePath, startOffset),
    end: createSourcePositionForFileOffset(source, filePath, endOffset)
  }
}

export function withWorkspaceFile(
  state: EditorState,
  filePath: string,
  contents: string
): EditorState {
  return {
    ...state,
    workspace: {
      ...state.workspace,
      files: {
        ...state.workspace.files,
        [filePath]: { path: filePath, contents }
      }
    }
  }
}

export function commitRenderedDraft(state: EditorState): EditorState {
  return applyRenderedSvgPages(state, [
    {
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }
  ])
}

function createSourcePositionForOffset(
  state: EditorState,
  offset: number
): NonNullable<EditorState['selectedSourceRange']>['start'] {
  const prefix = readEditorMainSource(state).slice(0, offset)
  const lastLineBreak = prefix.lastIndexOf('\n')

  return {
    path: state.workspace.mainFilePath,
    line: prefix.split('\n').length - 1,
    column: lastLineBreak === -1 ? offset : offset - lastLineBreak - 1,
    offset
  }
}

function createSourcePositionForFileOffset(
  source: string,
  path: string,
  offset: number
): NonNullable<EditorState['selectedSourceRange']>['start'] {
  const prefix = source.slice(0, offset)
  const lastLineBreak = prefix.lastIndexOf('\n')

  return {
    path,
    line: prefix.split('\n').length - 1,
    column: lastLineBreak === -1 ? offset : offset - lastLineBreak - 1,
    offset
  }
}
