export const EDITOR_COMMAND_CHANNELS = {
  undo: 'tylina:editor-command:undo',
  redo: 'tylina:editor-command:redo',
  formatDocument: 'tylina:editor-command:format-document',
  insertMarkup: 'tylina:editor-command:insert-markup',
  togglePrefixArea: 'tylina:editor-command:toggle-prefix-area',
  showDocumentContextMenu: 'tylina:editor-command:show-document-context-menu'
} as const

export const INSERT_MARKUP_COMMANDS = [
  'heading-1',
  'heading-2',
  'heading-3',
  'heading-4',
  'heading-5',
  'heading-6',
  'bullet-list',
  'numbered-list',
  'term-list',
  'paragraph-break',
  'line-break',
  'strong-emphasis',
  'emphasis',
  'raw-text',
  'inline-math',
  'block-math',
  'link',
  'label',
  'reference',
  'table',
  'quote',
  'footnote',
  'outline'
] as const

export type InsertMarkupCommand = (typeof INSERT_MARKUP_COMMANDS)[number]

export function normalizeInsertMarkupCommand(value: unknown): InsertMarkupCommand | null {
  return typeof value === 'string' &&
    (INSERT_MARKUP_COMMANDS as readonly string[]).includes(value)
    ? value as InsertMarkupCommand
    : null
}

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
  onInsertMarkup(handler: (command: InsertMarkupCommand) => void): () => void
  onTogglePrefixArea(handler: () => void): () => void
  showDocumentContextMenu(
    request: DocumentContextMenuRequest
  ): Promise<DocumentContextMenuResult>
}
