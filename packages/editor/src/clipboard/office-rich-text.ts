import type { EditorClipboardPayload } from '@tylina/editor-host/clipboard'

export interface RichClipboardHtml {
  html: string
  origin: 'MathML' | 'text/html'
}

export function hasRichClipboardRepresentation(payload: EditorClipboardPayload): boolean {
  return Boolean(payload.officeMathml || payload.html)
}

export function resolveRichClipboardHtml(
  payload: EditorClipboardPayload
): RichClipboardHtml | null {
  return automaticRichClipboardHtmlCandidates(payload)[0] ?? null
}

export function automaticRichClipboardHtmlCandidates(
  payload: EditorClipboardPayload
): RichClipboardHtml[] {
  if (payload.officeMathml) {
    return [{ html: payload.officeMathml, origin: 'MathML' }]
  }
  return payload.html ? [{ html: payload.html, origin: 'text/html' }] : []
}
