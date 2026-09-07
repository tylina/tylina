const CACHE_NAME = 'tylina-runtime-v1'
class AssetIntegrityError extends Error {}
const CACHE_BUDGET = 256 * 1024 * 1024

export interface AssetRequest {
  url: string
  maxBytes: number
  sha256?: string
  networkFirst?: boolean
  signal?: AbortSignal
  redirect?: RequestRedirect
  validate?(bytes: Uint8Array<ArrayBuffer>): void
}

/** Derived bytes only. Canonical workspaces use a separate durable store. */
export async function loadAsset(request: AssetRequest): Promise<Uint8Array<ArrayBuffer>> {
  request.signal?.throwIfAborted()
  // Preview, LSP and source tools own separate Workers. A shared origin lock lets
  // the next consumer read verified cached bytes instead of downloading them again.
  // Mutable catalogs deliberately retain their network-first refresh semantics.
  if (!request.networkFirst && typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(`${CACHE_NAME}:${request.url}`, { signal: request.signal }, () => loadCachedAsset(request))
  }
  return loadCachedAsset(request)
}

async function loadCachedAsset(request: AssetRequest): Promise<Uint8Array<ArrayBuffer>> {
  request.signal?.throwIfAborted()
  const cache = typeof caches !== 'undefined'
    ? await caches.open(CACHE_NAME).catch(() => null)
    : null
  const cached = await cache?.match(request.url).catch(() => undefined)
  const readCached = async () => {
    if (!cached) return undefined
    try {
      const bytes = await readBounded(cached, request.maxBytes)
      await validate(bytes, request)
      request.signal?.throwIfAborted()
      return bytes
    } catch {
      request.signal?.throwIfAborted()
      await cache?.delete(request.url).catch(() => false)
    }
  }
  if (!request.networkFirst) {
    const bytes = await readCached()
    if (bytes) return bytes
  }
  let bytes: Uint8Array<ArrayBuffer>
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await fetch(request.url, {
          redirect: request.redirect,
          cache: attempt ? 'reload' : request.networkFirst ? 'no-cache' : 'default',
          // Authenticated app assets keep their session; external registries receive no cookies.
          credentials: 'same-origin', signal: request.signal
            ? AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000)
        })
        if (!response.ok) throw new Error(`Could not load ${assetName(request.url)} (HTTP ${response.status})`)
        bytes = await readBounded(response, request.maxBytes)
        await validate(bytes, request)
        break
      } catch (error) {
        if (!(error instanceof AssetIntegrityError) || attempt > 0) throw error
      }
    }
    request.signal?.throwIfAborted()
  } catch (error) {
    request.signal?.throwIfAborted()
    if (request.networkFirst) {
      const fallback = await readCached()
      if (fallback) return fallback
    }
    throw error
  }
  if (cache) {
    // Cache denial/quota failure cannot turn a successful compile into a failure.
    await cache.put(request.url, new Response(bytes.slice().buffer, {
      headers: { 'content-length': String(bytes.length), 'content-type': 'application/octet-stream' }
    })).then(() => evictOldAssets(cache)).catch(() => undefined)
  }
  request.signal?.throwIfAborted()
  return bytes
}

async function validate(bytes: Uint8Array<ArrayBuffer>, request: AssetRequest) {
  if (request.sha256 && await sha256(bytes) !== request.sha256) {
    throw new AssetIntegrityError(`Integrity check failed for ${assetName(request.url)}`)
  }
  request.signal?.throwIfAborted()
  request.validate?.(bytes)
}

export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function readBounded(response: Response, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Downloaded asset has no body')
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > maxBytes) throw new Error('Downloaded asset exceeds its size limit')
      chunks.push(value)
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined)
    throw error
  } finally { reader.releaseLock() }
  const result = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength }
  return result
}

async function evictOldAssets(cache: Cache) {
  const entries = await Promise.all((await cache.keys()).map(async (key) => ({
    key, size: Number((await cache.match(key))?.headers.get('content-length') ?? 0)
  })))
  let size = entries.reduce((sum, entry) => sum + entry.size, 0)
  for (const entry of entries) {
    if (size <= CACHE_BUDGET) break
    await cache.delete(entry.key)
    size -= entry.size
  }
}

function assetName(url: string) {
  return new URL(url).pathname.split('/').at(-1) || 'compiler asset'
}
