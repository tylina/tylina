import { sha256 } from './crypto'
import {
  listCoreSkillResources,
  parseCoreSkillCollectionDescriptor,
  type CoreSkillCollectionDescriptor
} from './core-skill-collection'
import { createSkillResourceReader, MAX_MCP_SKILL_RESOURCE_BYTES, skillResourceMediaType, type SkillResourceManifest, type SkillResourceAsset } from './skills'

/** Exact reads retain bounded content; listing retains only parsed standard frontmatter. */
export function createBrowserSkillResourceReader(base: URL, options: {
  fetch?: typeof fetch; signal?: AbortSignal
} = {}) {
  const request = options.fetch ?? ((...args) => fetch(...args))
  const lifetime = new AbortController(), signal = options.signal ? AbortSignal.any([options.signal, lifetime.signal]) : lifetime.signal
  const manifestUrl = new URL('agent-skills/manifest.json', base), objectsUrl = new URL('agent-skills/objects/', base)
  let manifest: Promise<{
    collection: CoreSkillCollectionDescriptor
    resources: Map<string, SkillResourceAsset>
  }> | null = null
  const cache = new Map<string, Uint8Array<ArrayBuffer>>()
  const load = async (
    url: URL,
    limit: number,
    fresh = false,
    requestSignal?: AbortSignal
  ) => {
    requestSignal?.throwIfAborted()
    const response = await request(url, { credentials: 'same-origin', redirect: 'error', cache: fresh ? 'no-cache' : 'default',
      signal: AbortSignal.any([signal, ...(requestSignal ? [requestSignal] : []), AbortSignal.timeout(30_000)]) })
    if (!response.ok || !response.body) throw new Error('The packaged Skill resource could not be loaded')
    const reader = response.body.getReader(), chunks: Uint8Array[] = []
    let size = 0, done = false
    try {
      while (true) {
        const result = await reader.read()
        if (result.done) { done = true; break }
        size += result.value.length
        if (size > limit) throw new Error('The packaged Skill resource exceeds its byte limit')
        chunks.push(result.value)
      }
    } finally { if (!done) await reader.cancel().catch(() => undefined); reader.releaseLock() }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
    return bytes
  }
  const assets = () => manifest ??= (async () => {
    // The manifest is an immutable collection snapshot shared by list/read callers.
    // A cancelled turn stops waiting through createSkillResourceReader, but must not
    // cancel and poison the shared load for an unrelated caller.
    const bytes = await load(manifestUrl, 2 * 1024 * 1024, true)
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as SkillResourceManifest
    if (value.version !== 1 || !Array.isArray(value.resources) ||
      value.resources.length > 20_000) throw new Error('Invalid Skill resource manifest')
    const collection = parseCoreSkillCollectionDescriptor(value.collection)
    const result = new Map<string, SkillResourceAsset>()
    for (const entry of value.resources) {
      const url = new URL(entry.asset, base)
      if (!skillResourceMediaType(entry.path) || result.has(entry.path) || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0 || entry.bytes > MAX_MCP_SKILL_RESOURCE_BYTES ||
        typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256) || url.origin !== objectsUrl.origin ||
        !url.pathname.startsWith(objectsUrl.pathname) || url.username || url.password || url.search || url.hash) throw new Error('Invalid Skill resource entry')
      result.set(entry.path, entry)
    }
    return { collection, resources: result }
  })().catch((error) => { manifest = null; throw error })
  const readResourceBytes = async (
    path: string,
    requestSignal: AbortSignal | undefined,
    retain: boolean
  ) => {
    AbortSignal.any([signal, ...(requestSignal ? [requestSignal] : [])]).throwIfAborted()
    const entry = (await assets()).resources.get(path)
    requestSignal?.throwIfAborted()
    if (!entry) throw new Error('Skill resource is unavailable')
    const cached = cache.get(entry.sha256)
    if (cached) {
      requestSignal?.throwIfAborted()
      cache.delete(entry.sha256)
      cache.set(entry.sha256, cached)
      return cached
    }
    const bytes = await load(new URL(entry.asset, base), entry.bytes, false, requestSignal)
    if (bytes.length !== entry.bytes || await sha256(bytes) !== entry.sha256) throw new Error('The packaged Skill resource does not match its manifest')
    requestSignal?.throwIfAborted()
    if (retain) {
      cache.set(entry.sha256, bytes)
      while (cache.size > 64) cache.delete(cache.keys().next().value!)
    }
    return bytes
  }
  const read = createSkillResourceReader({
    read: (path, _limit, requestSignal) =>
      readResourceBytes(path, requestSignal, true)
  })
  const readMetadata = createSkillResourceReader({
    read: (path, _limit, requestSignal) =>
      readResourceBytes(path, requestSignal, false)
  })
  return {
    read,
    list: () => listCoreSkillResources(readMetadata),
    describe: async () => (await assets()).collection,
    dispose() { lifetime.abort(); cache.clear(); manifest = null }
  }
}
