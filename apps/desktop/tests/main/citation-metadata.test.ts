import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { CITATION_METADATA_CHANNELS } from '@tylina/editor-host/citation-metadata'
import { describe, expect, test, vi } from 'vitest'
import { registerCitationMetadataIpc } from '../../src/main/citation-metadata'

describe('citation metadata IPC', () => {
  test('accepts only the editor main frame and normalizes the bounded identifier', async () => {
    const routes = new Map<string, (event: IpcMainInvokeEvent, input: unknown) => unknown>()
    const webContents = { mainFrame: {}, isDestroyed: () => false }
    const lookup = vi.fn(async () => ({
      provider: 'Crossref' as const,
      entryType: 'article' as const,
      title: 'Paper',
      authors: []
    }))
    registerCitationMetadataIpc({
      handle(channel, handler) {
        routes.set(channel, handler)
        return this as never
      }
    }, () => ({
      isDestroyed: () => false,
      webContents
    }) as unknown as Pick<BrowserWindow, 'isDestroyed' | 'webContents'>, { lookup })
    const handler = routes.get(CITATION_METADATA_CHANNELS.lookup)!
    const event = { sender: webContents, senderFrame: webContents.mainFrame } as never

    await expect(handler(event, { kind: 'doi', value: '10.1000/ABC' }))
      .resolves.toMatchObject({ title: 'Paper' })
    expect(lookup).toHaveBeenCalledWith({ kind: 'doi', value: '10.1000/ABC' })

    expect(() => handler({ sender: {}, senderFrame: {} } as never, {
      kind: 'doi', value: '10.1000/ABC'
    })).toThrow('Untrusted citation metadata IPC sender')
    expect(() => handler(event, {
      kind: 'doi', value: 'https://attacker.invalid/anything'
    })).toThrow(/doi\.org|valid DOI/u)
    expect(() => handler(event, {
      kind: 'url', value: 'https://attacker.invalid/anything'
    })).toThrow('Invalid citation identifier')
    expect(lookup).toHaveBeenCalledOnce()
  })
})
