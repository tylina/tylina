import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

export const RENAME_NOT_READY_REASON = 'Rename is available after Tinymist finishes syncing.'
export const RENAME_NOT_AVAILABLE_REASON = 'Place the caret on a renameable symbol.'
export const RENAME_PREPARE_FAILED_REASON = 'Tinymist could not prepare this rename.'
export const RENAME_EDIT_FAILED_REASON = 'Tinymist did not return a valid rename edit.'

export function createMonacoRenameRejection({
  position,
  reason
}: {
  position: monaco.IPosition
  reason: string
}): monaco.languages.RenameLocation & monaco.languages.Rejection {
  return {
    range: {
      startLineNumber: position.lineNumber,
      startColumn: position.column,
      endLineNumber: position.lineNumber,
      endColumn: position.column
    },
    text: '',
    rejectReason: reason
  }
}

export function createMonacoRenameEditRejection(
  reason = RENAME_EDIT_FAILED_REASON
): monaco.languages.WorkspaceEdit & monaco.languages.Rejection {
  return {
    edits: [],
    rejectReason: reason
  }
}
