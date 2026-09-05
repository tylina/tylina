import type { SourceRange } from '@tylina/document-intelligence'

import type { EditorState } from '../types'
import { isWorkspaceEditableSourceRange } from './source-selection'
import { canDocumentFileNavigationPolicyInteractWithFilePath } from './document-file-navigation'

export function createDocumentInteractableFilePaths(state: EditorState): string[] {
  return Object.keys(state.workspace.files).filter((filePath) =>
    canDocumentInteractWithFilePath(state, filePath)
  )
}

function canDocumentInteractWithFilePath(state: EditorState, filePath: string): boolean {
  return (
    canDocumentFileNavigationPolicyInteractWithFilePath(
      state.documentFileNavigationPolicy,
      filePath
    ) &&
    (state.documentInteractionScope === 'workspace' || filePath === state.workspace.mainFilePath)
  )
}

export function canDocumentInteractWithSourceRange(
  state: EditorState,
  range: SourceRange
): boolean {
  if (!isWorkspaceEditableSourceRange(state.workspace, range)) {
    return false
  }

  if (!canDocumentInteractWithFilePath(state, range.filePath)) {
    return false
  }

  return true
}
