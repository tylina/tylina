import {
  MARKDOWN_CLIPBOARD_MIME,
  OFFICE_MATHML_CLIPBOARD_MIMES,
  RTF_CLIPBOARD_MIME,
  TEX_CLIPBOARD_MIMES,
  TYLINA_TYPST_SOURCE_MIME,
  VSCODE_COPY_METADATA_MIME,
  VSCODE_EDITOR_DATA_MIME,
  readCodeEditorLanguage,
  type EditorClipboardPayload,
  type EditorClipboardRepresentation
} from '../../shared/clipboard'

interface ClipboardReader {
  readText(): string
  readHTML(): string
  readRTF(): string
  has(format: string): boolean
  readBuffer(format: string): Buffer
}

export function readEditorClipboardPayload(clipboard: ClipboardReader): EditorClipboardPayload {
  const plainText = clipboard.readText()
  const html = clipboard.readHTML()
  const typstSource = readClipboardUtf8(clipboard, TYLINA_TYPST_SOURCE_MIME)
  const markdownText = readClipboardUtf8(clipboard, MARKDOWN_CLIPBOARD_MIME)
  const texRepresentation = readFirstUtf8Representation(clipboard, TEX_CLIPBOARD_MIMES)
  const mathmlRepresentation = readFirstMathmlRepresentation(clipboard)
  const rtf = readClipboardRtf(clipboard)
  const editorData = readClipboardUtf8(clipboard, VSCODE_EDITOR_DATA_MIME)
  const copyMetadata = readClipboardUtf8(clipboard, VSCODE_COPY_METADATA_MIME)
  const codeEditorLanguage = readCodeEditorLanguage(editorData ?? '')
  const representations: EditorClipboardRepresentation[] = [
    ...(clipboardHas(clipboard, 'text/plain') || plainText
      ? [{ mimeType: 'text/plain', text: plainText }]
      : []),
    ...(clipboardHas(clipboard, 'text/html') || html
      ? [{ mimeType: 'text/html', text: html }]
      : []),
    ...(typstSource !== undefined
      ? [{ mimeType: TYLINA_TYPST_SOURCE_MIME, text: typstSource }]
      : []),
    ...(markdownText !== undefined
      ? [{ mimeType: MARKDOWN_CLIPBOARD_MIME, text: markdownText }]
      : []),
    ...(texRepresentation ? [texRepresentation] : []),
    ...(mathmlRepresentation ? [mathmlRepresentation] : []),
    ...(rtf !== undefined ? [{ mimeType: RTF_CLIPBOARD_MIME, text: rtf }] : []),
    ...(copyMetadata !== undefined
      ? [{ mimeType: VSCODE_COPY_METADATA_MIME, text: copyMetadata }]
      : []),
    ...(editorData !== undefined
      ? [{ mimeType: VSCODE_EDITOR_DATA_MIME, text: editorData }]
      : [])
  ]
  return {
    plainText,
    html,
    ...(typstSource !== undefined ? { typstSource } : {}),
    ...(markdownText !== undefined ? { markdownText } : {}),
    ...(texRepresentation ? { texSource: texRepresentation.text } : {}),
    ...(mathmlRepresentation ? { officeMathml: mathmlRepresentation.text } : {}),
    ...(rtf !== undefined ? { rtf } : {}),
    ...(editorData !== undefined || copyMetadata !== undefined ? { codeEditor: true } : {}),
    ...(codeEditorLanguage ? { codeEditorLanguage } : {}),
    representations
  }
}

function readFirstUtf8Representation(
  clipboard: ClipboardReader,
  mimeTypes: readonly string[]
): EditorClipboardRepresentation | undefined {
  for (const mimeType of mimeTypes) {
    const text = readClipboardUtf8(clipboard, mimeType)
    if (text !== undefined) return { mimeType, text }
  }
  return undefined
}

function readFirstMathmlRepresentation(
  clipboard: ClipboardReader
): EditorClipboardRepresentation | undefined {
  for (const mimeType of OFFICE_MATHML_CLIPBOARD_MIMES) {
    if (!clipboardHas(clipboard, mimeType)) continue
    try {
      const text = normalizeOfficeMathml(clipboard.readBuffer(mimeType).toString('utf16le'))
      if (text) return { mimeType, text }
    } catch {
      // The remaining compatibility name may still be available.
    }
  }
  return undefined
}

function normalizeOfficeMathml(value: string): string {
  return value.replace(/^\uFEFF/, '').replace(/\0+$/u, '')
}

function readClipboardRtf(clipboard: ClipboardReader): string | undefined {
  try {
    const rtf = clipboard.readRTF()
    return clipboardHas(clipboard, RTF_CLIPBOARD_MIME) || rtf ? rtf : undefined
  } catch {
    return undefined
  }
}

function readClipboardUtf8(clipboard: ClipboardReader, mimeType: string): string | undefined {
  try {
    if (!clipboardHas(clipboard, mimeType)) return undefined
    return clipboard.readBuffer(mimeType).toString('utf8')
  } catch {
    return undefined
  }
}

function clipboardHas(clipboard: ClipboardReader, mimeType: string): boolean {
  try {
    return clipboard.has(mimeType)
  } catch {
    return false
  }
}
