import {
  createWorkspacePathRelative
} from '@tylina/editor-host/workspace-path'
import type {
  WorkspaceAgentInsertionPointAttachment
} from '@tylina/editor-host/workspace-agent'
import {
  isDocumentBlankLineInsertionPoint,
  type DocumentWhitespaceHintState
} from '../document/whitespace-hint'

const INSERTION_SOURCE_ANCHOR_LENGTH = 2048

type InsertionContextState = DocumentWhitespaceHintState & {
  workspace: DocumentWhitespaceHintState['workspace'] & {
    rootPath: string
  }
}

export function createWorkspaceAgentInsertionPointContext(
  state: InsertionContextState
): WorkspaceAgentInsertionPointAttachment | null {
  if (!isDocumentBlankLineInsertionPoint(state)) return null
  const range = state.selectedSourceRange
  if (
    !range ||
    range.filePath !== range.start.path ||
    range.filePath !== range.end.path ||
    range.start.offset !== range.end.offset
  ) {
    return null
  }
  const source = state.workspace.files[range.filePath]?.contents
  const offset = range.start.offset
  if (
    source === undefined ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > source.length
  ) {
    return null
  }
  const relativePath = createWorkspacePathRelative({
    rootPath: state.workspace.rootPath,
    path: range.filePath
  })
  if (!relativePath) return null
  const position = lineAndColumnAtOffset(source, offset)
  return {
    kind: 'insertion-point',
    filePath: relativePath,
    line: position.line,
    column: position.column,
    sourceBefore: source.slice(
      Math.max(0, offset - INSERTION_SOURCE_ANCHOR_LENGTH),
      offset
    ),
    sourceAfter: source.slice(
      offset,
      Math.min(source.length, offset + INSERTION_SOURCE_ANCHOR_LENGTH)
    )
  }
}

function lineAndColumnAtOffset(
  source: string,
  offset: number
): { line: number; column: number } {
  let line = 1
  let lineStart = 0
  for (let index = 0; index < offset; index += 1) {
    if (source.charCodeAt(index) !== 10) continue
    line += 1
    lineStart = index + 1
  }
  return {
    line,
    column: Array.from(source.slice(lineStart, offset)).length + 1
  }
}
