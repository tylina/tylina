import type { EditorClipboardPayload } from './clipboard'

export const CONTENT_IMPORT_CHANNELS = {
  showTool: 'tylina:content-import:show-tool',
  readClipboard: 'tylina:content-import:read-clipboard'
} as const

export interface ContentImportApi {
  onShowTool(handler: () => void): () => void
  readClipboard(): Promise<EditorClipboardPayload>
}
