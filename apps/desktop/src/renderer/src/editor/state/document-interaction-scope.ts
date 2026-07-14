import type { SourceRange } from '@tylina/document-intelligence'

import type { EditorState } from '../types'
import { isWorkspaceEditableSourceRange } from './source-selection'

export function canDocumentInteractWithSourceRange(
  state: EditorState,
  range: SourceRange
): boolean {
  if (!isWorkspaceEditableSourceRange(state.workspace, range)) {
    return false
  }

  return (
    state.documentInteractionScope === 'workspace' ||
    range.filePath === state.workspace.mainFilePath
  )
}
