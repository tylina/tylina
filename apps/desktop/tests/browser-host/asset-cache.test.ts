import { afterEach, expect, test, vi } from 'vitest'
import { loadAsset } from '../../../../packages/wasm-runtime/src/asset-cache'

afterEach(() => vi.unstubAllGlobals())

function memoryCache() {
  const entries = new Map<string, Response>()
  const cache = {
    async match(key: string) { return entries.get(key)?.clone() },
    async put(key: string, value: Response) { entries.set(key, value.clone()) },
    async delete(key: string) { return entries.delete(key) },
    async keys() { return [...entries.keys()] }
  }
  vi.stubGlobal('caches', { async open() { return cache } })
  return cache
}

test('a mutable catalog refreshes its cache and retains the latest valid offline copy', async () => {
  memoryCache()
  const fetch = vi.fn().mockResolvedValueOnce(new Response('[1]'))
    .mockResolvedValueOnce(new Response('[2]')).mockRejectedValueOnce(new TypeError('offline'))
  vi.stubGlobal('fetch', fetch)
  const request = { url: 'https://assets.test/catalog.json', maxBytes: 100, networkFirst: true,
    validate: (bytes: Uint8Array) => { JSON.parse(new TextDecoder().decode(bytes)) } }
  expect(new TextDecoder().decode(await loadAsset(request))).toBe('[1]')
  expect(new TextDecoder().decode(await loadAsset(request))).toBe('[2]')
  expect(new TextDecoder().decode(await loadAsset(request))).toBe('[2]')
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(fetch).toHaveBeenCalledWith(request.url, expect.objectContaining({ credentials: 'same-origin' }))
})

test('cancelling a network-first request does not return the cached catalog', async () => {
  const cache = memoryCache()
  const url = 'https://assets.test/catalog.json'
  await cache.put(url, new Response('[1]'))
  const abort = new AbortController()
  vi.stubGlobal('fetch', async () => { abort.abort(); throw abort.signal.reason })
  await expect(loadAsset({ url, maxBytes: 100, networkFirst: true, signal: abort.signal }))
    .rejects.toMatchObject({ name: 'AbortError' })
})

test('cancellation during a cached read never publishes the result', async () => {
  const cache = memoryCache()
  const url = 'https://assets.test/compiler.wasm'
  await cache.put(url, new Response('cached'))
  const abort = new AbortController()
  vi.stubGlobal('fetch', vi.fn())
  await expect(loadAsset({ url, maxBytes: 100, signal: abort.signal,
    validate: () => abort.abort() })).rejects.toMatchObject({ name: 'AbortError' })
})

test('a corrupt immutable cached asset is evicted and replaced only after validation', async () => {
  const cache = memoryCache()
  const url = 'https://assets.test/template.zip'
  await cache.put(url, new Response('corrupt'))
  const fetch = vi.fn(async () => new Response('valid'))
  vi.stubGlobal('fetch', fetch)
  const request = { url, maxBytes: 100, validate: (bytes: Uint8Array) => {
    if (new TextDecoder().decode(bytes) !== 'valid') throw new Error('bad archive')
  } }
  expect(new TextDecoder().decode(await loadAsset(request))).toBe('valid')
  expect(new TextDecoder().decode(await loadAsset(request))).toBe('valid')
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('an invalid HTTP-cached asset is retried once without bypassing integrity validation', async () => {
  memoryCache()
  const good = new TextEncoder().encode('good')
  const hash = await crypto.subtle.digest('SHA-256', good)
  const sha256 = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
  const fetch = vi.fn().mockResolvedValueOnce(new Response('oops')).mockResolvedValueOnce(new Response(good))
  vi.stubGlobal('fetch', fetch)
  expect(await loadAsset({ url: 'https://assets.test/runtime.wasm', maxBytes: 4, sha256 })).toEqual(good)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls[1][1]).toMatchObject({ cache: 'reload' })
})
