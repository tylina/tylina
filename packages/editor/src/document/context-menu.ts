import type { EditorCommandsApi } from '@tylina/editor-host/editor-commands'
import type { EditorPasteCommand } from '@tylina/editor-host/clipboard'
import { createSelectedWorkspaceSourceText } from '../editor/state'
import type { EditorState } from '../editor/state'

export interface DocumentContextMenuSourceCommands {
  cut(): unknown
  paste(command: EditorPasteCommand): unknown
}

export function openDocumentContextMenu({
  commands,
  state,
  hasDocumentIntelligence,
  hasSourceLens,
  sourceCommands
}: {
  commands: EditorCommandsApi | undefined
  state: EditorState
  hasDocumentIntelligence: boolean
  hasSourceLens: boolean
  sourceCommands: DocumentContextMenuSourceCommands
}): void {
  if (!commands) return
  const selectedText = createSelectedWorkspaceSourceText({
    workspace: state.workspace,
    selectedSourceRange: state.selectedSourceRange
  })
  void commands.showDocumentContextMenu({
    selectedText: selectedText ?? '',
    canEdit:
      hasDocumentIntelligence &&
      Boolean(state.selectedSourceRange) &&
      state.preview.kind === 'typst' &&
      !hasSourceLens
  }).then((result) => {
    if (result?.command === 'cut') {
      sourceCommands.cut()
    } else if (result?.command === 'paste') {
      sourceCommands.paste(result.paste)
    }
  })
}
