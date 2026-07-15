import {
  TYLINA_TYPST_SOURCE_MIME,
  VSCODE_COPY_METADATA_MIME,
  VSCODE_EDITOR_DATA_MIME,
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
  const types = Array.from(data.types ?? [])
  const codeEditor = [VSCODE_EDITOR_DATA_MIME, VSCODE_COPY_METADATA_MIME].some(
    (mime) => types.includes(mime) || Boolean(data.getData(mime))
  )
  return {
    plainText: data.getData('text/plain'),
    html: data.getData('text/html'),
    ...(typstSource || types.includes(TYLINA_TYPST_SOURCE_MIME) ? { typstSource } : {}),
    ...(codeEditor ? { codeEditor: true } : {})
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
