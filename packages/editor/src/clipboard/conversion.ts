import { TYLINA_TYPST_SOURCE_MIME, createTylinaTypstClipboardHtml, type ClipboardPasteMode, type EditorClipboardPayload } from '@tylina/editor-host/clipboard'

export type ResolvedClipboardTextKind = 'typst-source' | 'plain-text'

export interface ResolvedClipboardTextPaste {
  text: string
  kind: ResolvedClipboardTextKind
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
