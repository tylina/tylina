import type { EditorClipboardPayload } from './clipboard'

export const CONTENT_IMPORT_CHANNELS = {
  showTool: 'tylina:content-import:show-tool',
  readClipboard: 'tylina:content-import:read-clipboard'
} as const

export interface ContentImportApi {
  onShowTool(handler: () => void): () => void
  /** Browser hosts may consume the exact paste event; native hosts can read additional system formats. */
  readClipboard(eventPayload?: EditorClipboardPayload): Promise<EditorClipboardPayload>
}
