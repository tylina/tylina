export const EDITOR_COMMAND_CHANNELS = {
  undo: 'tylina:editor-command:undo',
  redo: 'tylina:editor-command:redo',
  showDocumentContextMenu: 'tylina:editor-command:show-document-context-menu'
} as const

export interface DocumentContextMenuRequest {
  selectedText: string
  canEdit: boolean
}

export type DocumentContextMenuResult =
  | { command: 'copy' }
  | { command: 'cut' }
  | { command: 'paste'; text: string }
  | null

export interface EditorCommandsApi {
  onUndo(handler: () => void): () => void
  onRedo(handler: () => void): () => void
  showDocumentContextMenu(
    request: DocumentContextMenuRequest
  ): Promise<DocumentContextMenuResult>
}
