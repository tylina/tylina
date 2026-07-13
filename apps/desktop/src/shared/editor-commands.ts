export const EDITOR_COMMAND_CHANNELS = {
  undo: 'tylina:editor-command:undo',
  redo: 'tylina:editor-command:redo',
  formatDocument: 'tylina:editor-command:format-document',
  togglePrefixArea: 'tylina:editor-command:toggle-prefix-area',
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
  onFormatDocument(handler: () => void): () => void
  onTogglePrefixArea(handler: () => void): () => void
  showDocumentContextMenu(
    request: DocumentContextMenuRequest
  ): Promise<DocumentContextMenuResult>
}
