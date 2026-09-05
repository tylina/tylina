import {
  TYLINA_TYPST_SOURCE_MIME,
  MARKDOWN_CLIPBOARD_MIME,
  OFFICE_MATHML_CLIPBOARD_MIMES,
  TEX_CLIPBOARD_MIMES,
  VSCODE_COPY_METADATA_MIME,
  VSCODE_EDITOR_DATA_MIME,
  createTylinaTypstClipboardHtml,
  readCodeEditorLanguage,
  readTylinaTypstSourceFromHtml,
  type ClipboardPasteMode,
  type EditorClipboardPayload
} from '@tylina/editor-host/clipboard'

export type ResolvedClipboardTextKind = 'typst-source' | 'plain-text'

export interface ResolvedClipboardTextPaste {
  text: string
  kind: ResolvedClipboardTextKind
}

export function createEditorClipboardPayload(data: DataTransfer): EditorClipboardPayload {
  const html = data.getData('text/html')
  const typstSource = data.getData(TYLINA_TYPST_SOURCE_MIME) ||
    readTylinaTypstSourceFromHtml(html)
  const markdownText = data.getData(MARKDOWN_CLIPBOARD_MIME)
  const texSource = TEX_CLIPBOARD_MIMES
    .map((mime) => data.getData(mime))
    .find(Boolean)
  const officeMathml = OFFICE_MATHML_CLIPBOARD_MIMES
    .map((mime) => data.getData(mime))
    .find(Boolean)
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
    VSCODE_COPY_METADATA_MIME,
    VSCODE_EDITOR_DATA_MIME
  ].flatMap((mimeType) => {
    const text = data.getData(mimeType)
    return text || types.includes(mimeType) ? [{ mimeType, text }] : []
  })
  return {
    plainText: data.getData('text/plain'),
    html,
    ...(typstSource || types.includes(TYLINA_TYPST_SOURCE_MIME) ? { typstSource } : {}),
    ...(markdownText || types.includes(MARKDOWN_CLIPBOARD_MIME) ? { markdownText } : {}),
    ...(texSource ? { texSource } : {}),
    ...(officeMathml ? { officeMathml } : {}),
    ...(codeEditor ? { codeEditor: true } : {}),
    ...(codeEditorLanguage ? { codeEditorLanguage } : {}),
    representations
  }
}

export function writeTypstSourceToClipboard(
  data: DataTransfer,
  source: string,
  plainText = source
): void {
  data.setData('text/plain', plainText)
  data.setData('text/html', createTylinaTypstClipboardHtml(source, plainText))
  try {
    data.setData(TYLINA_TYPST_SOURCE_MIME, source)
  } catch {
    // Some platform clipboards reject custom MIME data. text/plain remains usable externally.
  }
}

export function writeTypstSourceToSystemClipboard(
  source: string,
  plainText = source,
  documentTarget: Pick<Document, 'addEventListener' | 'removeEventListener' | 'execCommand'> =
    document
): boolean {
  let handled = false
  const handleCopy = (event: Event): void => {
    const clipboardEvent = event as ClipboardEvent
    if (!clipboardEvent.clipboardData) return
    handled = true
    clipboardEvent.preventDefault()
    clipboardEvent.stopImmediatePropagation()
    writeTypstSourceToClipboard(clipboardEvent.clipboardData, source, plainText)
  }

  documentTarget.addEventListener('copy', handleCopy, { capture: true, once: true })
  try {
    documentTarget.execCommand('copy')
  } finally {
    documentTarget.removeEventListener('copy', handleCopy, true)
  }
  return handled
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
  if (mode === 'markdown') {
    return null
  }
  if (payload.typstSource !== undefined) {
    return { text: payload.typstSource, kind: 'typst-source' }
  }
  return payload.plainText
    ? { text: payload.plainText, kind: 'plain-text' }
    : null
}
