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
  getState,
  hasDocumentIntelligence,
  hasSourceLens,
  sourceCommands
}: {
  commands: EditorCommandsApi | undefined
  state: EditorState
  getState(): EditorState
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
    const current = getState()
    if (current.workspace.rootPath !== state.workspace.rootPath ||
      current.workspace.mainFilePath !== state.workspace.mainFilePath ||
      current.workspace.sourceRevision !== state.workspace.sourceRevision ||
      current.workspace.files !== state.workspace.files ||
      current.selectedSourceRange !== state.selectedSourceRange ||
      current.activeEditingSurface !== state.activeEditingSurface ||
      current.sourceLensPreview !== state.sourceLensPreview) return
    if (result?.command === 'cut') {
      sourceCommands.cut()
    } else if (result?.command === 'paste') {
      sourceCommands.paste(result.paste)
    }
  })
}
