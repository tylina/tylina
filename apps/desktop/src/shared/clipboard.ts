export const TYLINA_TYPST_SOURCE_MIME = 'application/x-tylina-typst-source'
export const VSCODE_EDITOR_DATA_MIME = 'vscode-editor-data'
export const VSCODE_COPY_METADATA_MIME = 'application/vnd.code.copymetadata'

export const CLIPBOARD_PASTE_MODES = [
  'smart',
  'plain-text',
  'rich-text',
  'markdown'
] as const

export type ClipboardPasteMode = (typeof CLIPBOARD_PASTE_MODES)[number]

export interface EditorClipboardPayload {
  plainText: string
  html: string
  typstSource?: string
  codeEditor?: boolean
}

export interface EditorPasteCommand {
  mode: ClipboardPasteMode
  payload: EditorClipboardPayload
}

export function normalizeEditorClipboardPayload(value: unknown): EditorClipboardPayload | null {
  if (!isRecord(value) || typeof value.plainText !== 'string' || typeof value.html !== 'string') {
    return null
  }
  if (value.typstSource !== undefined && typeof value.typstSource !== 'string') {
    return null
  }
  if (value.codeEditor !== undefined && typeof value.codeEditor !== 'boolean') {
    return null
  }
  return {
    plainText: value.plainText,
    html: value.html,
    ...(value.typstSource !== undefined ? { typstSource: value.typstSource } : {}),
    ...(value.codeEditor !== undefined ? { codeEditor: value.codeEditor } : {})
  }
}

export function normalizeEditorPasteCommand(value: unknown): EditorPasteCommand | null {
  if (
    !isRecord(value) ||
    typeof value.mode !== 'string' ||
    !(CLIPBOARD_PASTE_MODES as readonly string[]).includes(value.mode)
  ) {
    return null
  }
  const payload = normalizeEditorClipboardPayload(value.payload)
  return payload ? { mode: value.mode as ClipboardPasteMode, payload } : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
