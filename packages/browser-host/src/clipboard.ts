import { createEditorClipboardPayload, EDITOR_CLIPBOARD_MIME_TYPES } from '@tylina/editor-host/clipboard-reader'
import { createTylinaTypstClipboardHtml, type ClipboardPasteMode, type EditorPasteCommand } from '@tylina/editor-host/clipboard'
import type { InsertImageCommand } from '@tylina/editor-host/editor-commands'
import { SUPPORTED_IMAGE_MIME_TYPES } from '@tylina/editor-host/image-types'
import { encodeBase64 } from './workspace/bytes'

const MAX_CLIPBOARD_BYTES = 32 * 1024 * 1024

export async function readBrowserClipboard(mode: ClipboardPasteMode, signal?: AbortSignal): Promise<EditorPasteCommand> {
  signal?.throwIfAborted()
  // ClipboardReadOptions is not present in the pinned DOM declarations yet.
  const clipboard: { read(options?: { unsanitized: string[] }): Promise<ClipboardItem[]> } = navigator.clipboard
  const items = await clipboard.read({ unsanitized: ['text/html'] })
  const data = new Map<string, string>()
  let size = 0
  for (const item of items) {
    for (const type of item.types) {
      signal?.throwIfAborted()
      if (!(EDITOR_CLIPBOARD_MIME_TYPES as readonly string[]).includes(type)) continue
      if (data.has(type)) continue
      const blob = await item.getType(type)
      size += blob.size
      if (size > MAX_CLIPBOARD_BYTES) throw new Error('The clipboard exceeds 32 MB')
      data.set(type, await blob.text())
    }
  }
  signal?.throwIfAborted()
  return { mode, payload: createEditorClipboardPayload({ types: [...data.keys()], getData: (type) => data.get(type) ?? '' }) }
}

export async function copyBrowserTypst(source: string) {
  await navigator.clipboard.write([new ClipboardItem({
    'text/plain': new Blob([source], { type: 'text/plain' }),
    'text/html': new Blob([createTylinaTypstClipboardHtml(source, source)], { type: 'text/html' })
  })])
}

export async function readBrowserClipboardImage(): Promise<InsertImageCommand> {
  const items = await navigator.clipboard.read()
  for (const item of items) {
    const type = item.types.find((type) => SUPPORTED_IMAGE_MIME_TYPES.has(type))
    if (type) return createBrowserImageCommand(await item.getType(type))
  }
  return { kind: 'error', reason: 'empty-clipboard' }
}

export async function createBrowserImageCommand(blob: Blob, suggestedName?: string): Promise<InsertImageCommand> {
  if (!SUPPORTED_IMAGE_MIME_TYPES.has(blob.type)) return { kind: 'error', reason: 'unsupported-type' }
  if (blob.size > MAX_CLIPBOARD_BYTES) return { kind: 'error', reason: 'too-large' }
  return { kind: 'insert', mimeType: blob.type, suggestedName, contentsBase64: encodeBase64(new Uint8Array(await blob.arrayBuffer())) }
}
