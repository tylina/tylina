export const TYLINA_TYPST_SOURCE_MIME = 'application/x-tylina-typst-source'
export const VSCODE_EDITOR_DATA_MIME = 'vscode-editor-data'
export const VSCODE_COPY_METADATA_MIME = 'application/vnd.code.copymetadata'
export const MARKDOWN_CLIPBOARD_MIME = 'text/markdown'
export const TEX_CLIPBOARD_MIMES = ['text/x-tex', 'text/latex', 'application/x-tex'] as const
export const OFFICE_MATHML_CLIPBOARD_MIMES = ['MathML', 'MathML Presentation'] as const

const TYLINA_TYPST_HTML_META_PREFIX =
  '<meta name="tylina-typst-source-v1" content="'
const TYLINA_TYPST_HTML_META_SUFFIX = '">'

export const CLIPBOARD_PASTE_MODES = [
  'smart',
  'plain-text',
  'rich-text',
  'markdown'
] as const

export type ClipboardPasteMode = (typeof CLIPBOARD_PASTE_MODES)[number]

export interface EditorClipboardRepresentation {
  mimeType: string
  text: string
}

export interface EditorClipboardPayload {
  plainText: string
  html: string
  typstSource?: string
  markdownText?: string
  texSource?: string
  officeMathml?: string
  codeEditor?: boolean
  codeEditorLanguage?: string
  representations?: EditorClipboardRepresentation[]
}

export interface EditorPasteCommand {
  mode: ClipboardPasteMode
  payload: EditorClipboardPayload
}

export function createTylinaTypstClipboardHtml(source: string, plainText: string): string {
  return (
    '<meta charset="utf-8">' +
    TYLINA_TYPST_HTML_META_PREFIX +
    encodeURIComponent(source) +
    TYLINA_TYPST_HTML_META_SUFFIX +
    '<div style="white-space: pre-wrap">' +
    escapeClipboardHtmlText(plainText) +
    '</div>'
  )
}

export function readTylinaTypstSourceFromHtml(html: string): string | undefined {
  const prefixIndex = html.indexOf(TYLINA_TYPST_HTML_META_PREFIX)
  if (prefixIndex < 0) return undefined
  const encodedStart = prefixIndex + TYLINA_TYPST_HTML_META_PREFIX.length
  const encodedEnd = html.indexOf(TYLINA_TYPST_HTML_META_SUFFIX, encodedStart)
  if (encodedEnd < 0) return undefined
  try {
    return decodeURIComponent(html.slice(encodedStart, encodedEnd))
  } catch {
    return undefined
  }
}

export function normalizeEditorClipboardPayload(value: unknown): EditorClipboardPayload | null {
  if (!isRecord(value) || typeof value.plainText !== 'string' || typeof value.html !== 'string') {
    return null
  }
  if (value.typstSource !== undefined && typeof value.typstSource !== 'string') {
    return null
  }
  if (value.markdownText !== undefined && typeof value.markdownText !== 'string') return null
  if (value.texSource !== undefined && typeof value.texSource !== 'string') return null
  if (value.officeMathml !== undefined && typeof value.officeMathml !== 'string') return null
  if (value.codeEditor !== undefined && typeof value.codeEditor !== 'boolean') {
    return null
  }
  if (
    value.codeEditorLanguage !== undefined &&
    typeof value.codeEditorLanguage !== 'string'
  ) {
    return null
  }
  const representations = normalizeClipboardRepresentations(value.representations)
  if (representations === null) return null
  return {
    plainText: value.plainText,
    html: value.html,
    ...(value.typstSource !== undefined ? { typstSource: value.typstSource } : {}),
    ...(value.markdownText !== undefined ? { markdownText: value.markdownText } : {}),
    ...(value.texSource !== undefined ? { texSource: value.texSource } : {}),
    ...(value.officeMathml !== undefined ? { officeMathml: value.officeMathml } : {}),
    ...(value.codeEditor !== undefined ? { codeEditor: value.codeEditor } : {}),
    ...(value.codeEditorLanguage !== undefined
      ? { codeEditorLanguage: value.codeEditorLanguage }
      : {}),
    ...(representations !== undefined ? { representations } : {})
  }
}

export function readCodeEditorLanguage(value: string): string | undefined {
  if (!value) return undefined
  try {
    const parsed = JSON.parse(value) as unknown
    if (!isRecord(parsed) || typeof parsed.mode !== 'string') return undefined
    const mode = parsed.mode.trim().toLowerCase()
    return mode || undefined
  } catch {
    return undefined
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

function escapeClipboardHtmlText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function normalizeClipboardRepresentations(
  value: unknown
): EditorClipboardRepresentation[] | undefined | null {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > 32) return null
  const representations: EditorClipboardRepresentation[] = []
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.mimeType !== 'string' ||
      !item.mimeType ||
      item.mimeType.length > 256 ||
      typeof item.text !== 'string'
    ) {
      return null
    }
    representations.push({ mimeType: item.mimeType, text: item.text })
  }
  return representations
}
