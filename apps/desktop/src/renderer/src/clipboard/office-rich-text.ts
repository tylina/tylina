import { parseRTF, toHTML } from '@jonahschulte/rtf-toolkit'

import type { EditorClipboardPayload } from '../../../shared/clipboard'

export interface RichClipboardHtml {
  html: string
  origin: 'MathML' | 'text/html' | 'text/rtf'
}

export function hasRichClipboardRepresentation(payload: EditorClipboardPayload): boolean {
  return Boolean(payload.officeMathml || payload.html || payload.rtf)
}

export function resolveRichClipboardHtml(
  payload: EditorClipboardPayload
): RichClipboardHtml | null {
  return richClipboardHtmlCandidates(payload)[0] ?? null
}

export function automaticRichClipboardHtmlCandidates(
  payload: EditorClipboardPayload
): RichClipboardHtml[] {
  if (payload.officeMathml) {
    return [{ html: payload.officeMathml, origin: 'MathML' }]
  }
  return payload.html ? [{ html: payload.html, origin: 'text/html' }] : []
}

export function richClipboardHtmlCandidates(
  payload: EditorClipboardPayload
): RichClipboardHtml[] {
  if (payload.officeMathml) {
    return [{ html: payload.officeMathml, origin: 'MathML' }]
  }
  const candidates: RichClipboardHtml[] = []
  if (payload.html) candidates.push({ html: payload.html, origin: 'text/html' })
  if (!payload.rtf) return candidates
  try {
    candidates.push({ html: toHTML(parseRTF(payload.rtf)), origin: 'text/rtf' })
  } catch {
    // Invalid RTF does not invalidate an independent HTML representation.
  }
  return candidates
}
