import { afterEach, expect, test, vi } from 'vitest'
import { createBrowserWorkspacePersistence } from '../../../../packages/browser-host/src/workspace/persistence'
import type { BrowserWorkspaceStore } from '../../../../packages/browser-host/src/workspace/store'
import type { BrowserWorkspaceSurface } from '../../../../packages/browser-host/src/workspace/surface'

vi.mock('@tylina/editor-host/pasted-image', async importOriginal => ({
  ...await importOriginal<typeof import('@tylina/editor-host/pasted-image')>(),
  MAX_PASTED_IMAGE_BYTES: 4, MAX_RICH_PASTE_IMAGE_BYTES: 6, MAX_RICH_PASTE_IMAGES: 4
}))
afterEach(() => vi.unstubAllGlobals())

test('cancels an image stream at the remaining batch budget and stops fetching once exhausted', async () => {
  const cancel = vi.fn(), read = vi.fn(), mutate = vi.fn()
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(Uint8Array.of(1, 2, 3, 4), { headers: { 'content-type': 'image/png' } }))
    .mockResolvedValueOnce(new Response(new ReadableStream({
      start(controller) { controller.enqueue(Uint8Array.of(1, 2, 3)) }, cancel
    }), { headers: { 'content-type': 'image/png' } }))
    .mockResolvedValueOnce(new Response(Uint8Array.of(5, 6), { headers: { 'content-type': 'image/png' } }))
  vi.stubGlobal('fetch', fetch)
  const api = createBrowserWorkspacePersistence({ read, mutate } as unknown as BrowserWorkspaceStore, {} as BrowserWorkspaceSurface)
  const result = await api.importRichPasteImages({ rootPath: '/work', sourceFilePath: '/work/main.typ',
    images: Array.from({ length: 5 }, (_, id) => ({ id, url: `https://example.test/${id}.png` })) })
  expect(result.images.map(image => image.status)).toEqual(['prepared', 'skipped', 'prepared', 'skipped', 'skipped'])
  expect(cancel).toHaveBeenCalledOnce()
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(read).not.toHaveBeenCalled()
  expect(mutate).not.toHaveBeenCalled()
})
