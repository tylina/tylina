import { SUPPORTED_IMAGE_MIME_TYPES } from './image-types'
import type { SourceCommandKind } from '@tylina/document-intelligence'
import type { EditorPasteCommand } from './clipboard'

export const EDITOR_COMMAND_CHANNELS = {
  undo: 'tylina:editor-command:undo',
  redo: 'tylina:editor-command:redo',
  selectAll: 'tylina:editor-command:select-all',
  format: 'tylina:editor-command:format',
  formatDocument: 'tylina:editor-command:format-document',
  insertMarkup: 'tylina:editor-command:insert-markup',
  insertImage: 'tylina:editor-command:insert-image',
  paste: 'tylina:editor-command:paste',
  togglePreambleArea: 'tylina:editor-command:toggle-preamble-area',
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
  'page-break',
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

export const FORMAT_COMMANDS = [
  'toggleStrong',
  'toggleEmphasis',
  'toggleUnderline',
  'toggleRaw',
  'toggleHighlight',
  'toggleStrikethrough',
  'toggleSuperscript',
  'toggleSubscript',
  'increaseHeading',
  'decreaseHeading'
] as const satisfies readonly SourceCommandKind[]

export type FormatCommand = (typeof FORMAT_COMMANDS)[number]

export const INSERT_IMAGE_ERROR_REASONS = [
  'empty-clipboard',
  'unsupported-type',
  'too-large',
  'read-failed'
] as const

export type InsertImageErrorReason = (typeof INSERT_IMAGE_ERROR_REASONS)[number]

export type InsertImageCommand =
  | {
      kind: 'insert'
      mimeType: string
      contentsBase64: string
      suggestedName?: string
    }
  | {
      kind: 'error'
      reason: InsertImageErrorReason
    }

export function normalizeInsertMarkupCommand(value: unknown): InsertMarkupCommand | null {
  return typeof value === 'string' &&
    (INSERT_MARKUP_COMMANDS as readonly string[]).includes(value)
    ? value as InsertMarkupCommand
    : null
}

export function normalizeFormatCommand(value: unknown): FormatCommand | null {
  return typeof value === 'string' &&
    (FORMAT_COMMANDS as readonly string[]).includes(value)
    ? value as FormatCommand
    : null
}

export function normalizeInsertImageCommand(value: unknown): InsertImageCommand | null {
  if (!isRecord(value)) return null
  if (
    value.kind === 'error' &&
    typeof value.reason === 'string' &&
    (INSERT_IMAGE_ERROR_REASONS as readonly string[]).includes(value.reason)
  ) {
    return { kind: 'error', reason: value.reason as InsertImageErrorReason }
  }
  if (
    value.kind !== 'insert' ||
    typeof value.mimeType !== 'string' ||
    !SUPPORTED_IMAGE_MIME_TYPES.has(value.mimeType.toLowerCase()) ||
    typeof value.contentsBase64 !== 'string' ||
    value.contentsBase64.length === 0 ||
    value.contentsBase64.length > 45_000_000 ||
    (value.suggestedName !== undefined && typeof value.suggestedName !== 'string')
  ) return null
  return {
    kind: 'insert',
    mimeType: value.mimeType.toLowerCase(),
    contentsBase64: value.contentsBase64,
    ...(value.suggestedName ? { suggestedName: value.suggestedName } : {})
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export interface DocumentContextMenuRequest {
  selectedText: string
  canEdit: boolean
}

export type DocumentContextMenuResult =
  | { command: 'copy' }
  | { command: 'cut' }
  | { command: 'paste'; paste: EditorPasteCommand }
  | null

export interface EditorCommandsApi {
  onUndo(handler: () => void): () => void
  onRedo(handler: () => void): () => void
  onSelectAll(handler: () => void): () => void
  onFormat(handler: (command: FormatCommand) => void): () => void
  onFormatDocument(handler: () => void): () => void
  onInsertMarkup(handler: (command: InsertMarkupCommand) => void): () => void
  onInsertImage(handler: (command: InsertImageCommand) => void): () => void
  onPaste(handler: (command: EditorPasteCommand) => void): () => void
  onTogglePreambleArea(handler: () => void): () => void
  showDocumentContextMenu(
    request: DocumentContextMenuRequest
  ): Promise<DocumentContextMenuResult>
}
