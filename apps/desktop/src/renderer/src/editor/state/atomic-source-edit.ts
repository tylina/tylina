import { applySourcePatchTransaction } from '@tylina/document-intelligence'

import { isDocumentAnchorPreviewPatch } from '../pending-source-patch'
import { createCollapsedSourceRange } from '../source-text'
import type { EditorState } from '../types'
import { applyEditorSourceResult } from './source-result'

export interface AtomicSourceEdit {
  filePath: string
  startOffset: number
  endOffset: number
  replacement: string
}

/**
 * Applies a tool-produced source edit as one canonical workspace transaction.
 *
 * Unlike keyboard input, an atomic edit already owns an exact source range and
 * replacement. It must not enter the Document typing/IME/anchor draft state
 * machine before becoming canonical.
 */
export function applyAtomicSourceEdit(
  state: EditorState,
  edit: AtomicSourceEdit
): EditorState {
  const workspaceSource = state.workspace.files[edit.filePath]?.contents
  if (workspaceSource === undefined) {
    return state
  }

  const mainFileEdit = edit.filePath === state.workspace.mainFilePath
  const editableSource = mainFileEdit ? state.source : workspaceSource
  const hasOnlyViewAnchor =
    isDocumentAnchorPreviewPatch(state.pendingSourcePatch) &&
    mainFileEdit &&
    editableSource === workspaceSource
  if (state.pendingSourcePatch && !hasOnlyViewAnchor) {
    return state
  }

  if (
    !Number.isInteger(edit.startOffset) ||
    !Number.isInteger(edit.endOffset) ||
    edit.startOffset < 0 ||
    edit.endOffset < edit.startOffset ||
    edit.endOffset > editableSource.length ||
    editableSource !== workspaceSource
  ) {
    return state
  }

  const nextFileSource =
    editableSource.slice(0, edit.startOffset) +
    edit.replacement +
    editableSource.slice(edit.endOffset)
  if (nextFileSource === editableSource) {
    return state
  }

  const selectedSourceRange = createCollapsedSourceRange({
    source: nextFileSource,
    mainFilePath: edit.filePath,
    offset: edit.startOffset + edit.replacement.length
  })
  const { workspace, history } = applySourcePatchTransaction({
    workspace: state.workspace,
    history: state.history,
    patch: {
      path: edit.filePath,
      before: workspaceSource,
      after: nextFileSource
    },
    viewState: {
      mode: state.mode,
      selectedSourceRange
    }
  })

  return {
    ...applyEditorSourceResult(state, {
      source:
        edit.filePath === workspace.mainFilePath
          ? nextFileSource
          : workspace.files[workspace.mainFilePath]?.contents ?? state.source,
      workspace,
      history,
      selectedSourceRange
    }),
    activeSourceFilePath: edit.filePath
  }
}
