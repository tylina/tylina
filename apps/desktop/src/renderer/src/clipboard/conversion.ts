import {
  TYLINA_TYPST_SOURCE_MIME,
  MARKDOWN_CLIPBOARD_MIME,
  OFFICE_MATHML_CLIPBOARD_MIMES,
  RTF_CLIPBOARD_MIME,
  TEX_CLIPBOARD_MIMES,
  VSCODE_COPY_METADATA_MIME,
  VSCODE_EDITOR_DATA_MIME,
  readCodeEditorLanguage,
  type ClipboardPasteMode,
  type EditorClipboardPayload
} from '../../../shared/clipboard'

export type ResolvedClipboardTextKind = 'typst-source' | 'plain-text'

export interface ResolvedClipboardTextPaste {
  text: string
  kind: ResolvedClipboardTextKind
}

export function createEditorClipboardPayload(data: DataTransfer): EditorClipboardPayload {
  const typstSource = data.getData(TYLINA_TYPST_SOURCE_MIME)
  const markdownText = data.getData(MARKDOWN_CLIPBOARD_MIME)
  const texSource = TEX_CLIPBOARD_MIMES
    .map((mime) => data.getData(mime))
    .find(Boolean)
  const officeMathml = OFFICE_MATHML_CLIPBOARD_MIMES
    .map((mime) => data.getData(mime))
    .find(Boolean)
  const rtf = data.getData(RTF_CLIPBOARD_MIME)
  const types = Array.from(data.types ?? [])
  const codeEditor = [VSCODE_EDITOR_DATA_MIME, VSCODE_COPY_METADATA_MIME].some(
    (mime) => types.includes(mime) || Boolean(data.getData(mime))
  )
  const codeEditorLanguage = readCodeEditorLanguage(data.getData(VSCODE_EDITOR_DATA_MIME))
  const representations = [
    'text/plain',
    'text/html',
    TYLINA_TYPST_SOURCE_MIME,
    MARKDOWN_CLIPBOARD_MIME,
    ...TEX_CLIPBOARD_MIMES,
    ...OFFICE_MATHML_CLIPBOARD_MIMES,
    RTF_CLIPBOARD_MIME,
    VSCODE_COPY_METADATA_MIME,
    VSCODE_EDITOR_DATA_MIME
  ].flatMap((mimeType) => {
    const text = data.getData(mimeType)
    return text || types.includes(mimeType) ? [{ mimeType, text }] : []
  })
  return {
    plainText: data.getData('text/plain'),
    html: data.getData('text/html'),
    ...(typstSource || types.includes(TYLINA_TYPST_SOURCE_MIME) ? { typstSource } : {}),
    ...(markdownText || types.includes(MARKDOWN_CLIPBOARD_MIME) ? { markdownText } : {}),
    ...(texSource ? { texSource } : {}),
    ...(officeMathml ? { officeMathml } : {}),
    ...(rtf || types.includes(RTF_CLIPBOARD_MIME) ? { rtf } : {}),
    ...(codeEditor ? { codeEditor: true } : {}),
    ...(codeEditorLanguage ? { codeEditorLanguage } : {}),
    representations
  }
}

export function writeTypstSourceToClipboard(data: DataTransfer, source: string): void {
  data.setData('text/plain', source)
  try {
    data.setData(TYLINA_TYPST_SOURCE_MIME, source)
  } catch {
    // Some platform clipboards reject custom MIME data. text/plain remains canonical and safe.
  }
}

export function resolveClipboardTextPaste({
  mode,
  payload
}: {
  mode: ClipboardPasteMode
  payload: EditorClipboardPayload
}): ResolvedClipboardTextPaste | null {
  if (mode === 'plain-text') {
    return payload.plainText ? { text: payload.plainText, kind: 'plain-text' } : null
  }
  if (mode === 'markdown' || mode === 'rich-text') {
    return null
  }
  if (payload.typstSource !== undefined) {
    return { text: payload.typstSource, kind: 'typst-source' }
  }
  return payload.plainText
    ? { text: payload.plainText, kind: 'plain-text' }
    : null
}
