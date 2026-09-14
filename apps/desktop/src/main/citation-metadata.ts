import { net, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent } from 'electron'
import {
  CITATION_METADATA_CHANNELS,
  createCitationMetadataApi,
  parseCitationIdentifier,
  type CitationIdentifier,
  type CitationMetadataApi
} from '@tylina/editor-host/citation-metadata'

export function registerCitationMetadataIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  getEditorWindow: () => Pick<BrowserWindow, 'isDestroyed' | 'webContents'> | null,
  service: CitationMetadataApi = createCitationMetadataApi((input, init) =>
    net.fetch(input instanceof URL ? input.href : input, {
      ...init,
      bypassCustomProtocolHandlers: true
    }))
): void {
  ipcMain.handle(CITATION_METADATA_CHANNELS.lookup, (event, input: unknown) => {
    assertTrustedMainFrame(event, getEditorWindow)
    return service.lookup(normalizeIdentifier(input))
  })
}

function normalizeIdentifier(input: unknown): CitationIdentifier {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid citation identifier')
  }
  const { kind, value } = input as Record<string, unknown>
  if ((kind !== 'doi' && kind !== 'arxiv') || typeof value !== 'string') {
    throw new Error('Invalid citation identifier')
  }
  const normalized = parseCitationIdentifier(`${kind}:${value}`)
  if (normalized.kind !== kind) throw new Error('Invalid citation identifier')
  return normalized
}

function assertTrustedMainFrame(
  event: IpcMainInvokeEvent,
  getEditorWindow: () => Pick<BrowserWindow, 'isDestroyed' | 'webContents'> | null
): void {
  const window = getEditorWindow()
  if (!window || window.isDestroyed() || window.webContents.isDestroyed() ||
      event.sender !== window.webContents || event.sender.isDestroyed() ||
      event.senderFrame !== event.sender.mainFrame) {
    throw new Error('Untrusted citation metadata IPC sender')
  }
}
