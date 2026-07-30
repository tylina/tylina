import type { SourceRange, WorkspaceState } from '../index'
import {
  countLineBreaks,
  sourceContentsForPath,
  utf8OffsetToUtf16Offset,
  workspaceFilePathForPath
} from './source-offset'

export function convertSourceRangeFromUtf8Offsets(
  workspace: WorkspaceState,
  range: SourceRange
): SourceRange {
  return {
    filePath: workspaceFilePathForPath(workspace, range.filePath),
    start: convertSourcePositionFromUtf8Offset(workspace, range.start),
    end: convertSourcePositionFromUtf8Offset(workspace, range.end)
  }
}

function convertSourcePositionFromUtf8Offset(
  workspace: WorkspaceState,
  position: SourceRange['start']
): SourceRange['start'] {
  const canonicalPath = workspaceFilePathForPath(workspace, position.path)
  const source = sourceContentsForPath(workspace, canonicalPath)
  const offset = utf8OffsetToUtf16Offset(source, position.offset)
  const prefix = source.slice(0, offset)
  const lastLineBreak = prefix.lastIndexOf('\n')
  return {
    path: canonicalPath,
    offset,
    line: countLineBreaks(prefix),
    column: lastLineBreak === -1 ? offset : offset - lastLineBreak - 1
  }
}
