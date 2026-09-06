import { translateBrowser } from '../locale'
import { openBrowserDatabase } from '../storage/open-database'
import { historyObjects, type HistoryIndex, type HistoryLimits } from './model'

export interface HistoryStorage {
  readIndex(rootPath: string): Promise<HistoryIndex | null>
  readObjects(rootPath: string, hashes: string[], revision: string): Promise<Map<string, string> | null>
  commit(expected: HistoryIndex | null, next: HistoryIndex, objects: Map<string, string>, limits: HistoryLimits): Promise<boolean>
  dispose(): void
}

/** History has its own bounded store; pruning can never delete canonical workspaces. */
export function createHistoryStorage(name: string): HistoryStorage {
  let database: Promise<IDBDatabase> | undefined
  let disposed = false
  const lifetime = new AbortController()
  const open = () => {
    if (disposed) return Promise.reject(new Error('Version history is closed'))
    if (database) return database
    const attempt = openBrowserDatabase(name, 1, {
      signal: lifetime.signal,
      upgrade(db) {
        db.createObjectStore('indexes', { keyPath: 'rootPath' })
        db.createObjectStore('objects')
      },
      onVersionChange() { if (database === attempt) database = undefined }
    })
    database = attempt
    void attempt.catch(() => { if (database === attempt) database = undefined })
    return attempt
  }

  const removeObjects = (transaction: IDBTransaction, root: string, hashes: Iterable<string>) => {
    for (const hash of hashes) transaction.objectStore('objects').delete([root, hash])
  }
  return {
    async readIndex(root) {
      return await request<HistoryIndex | undefined>((await open()).transaction('indexes').objectStore('indexes').get(root)) ?? null
    },
    async readObjects(root, hashes, revision) {
      const transaction = (await open()).transaction(['indexes', 'objects'])
      const index = await request<HistoryIndex | undefined>(transaction.objectStore('indexes').get(root))
      if (index?.revision !== revision) return null
      const store = transaction.objectStore('objects')
      const entries = await Promise.all(hashes.map(async (hash) => [hash, await request<string | undefined>(store.get([root, hash]))] as const))
      return new Map(entries.filter((entry): entry is readonly [string, string] => entry[1] !== undefined))
    },
    async commit(expected, next, objects, limits) {
      const transaction = (await open()).transaction(['indexes', 'objects'], 'readwrite', { durability: 'strict' })
      const done = completion(transaction)
      try {
        const indexes = transaction.objectStore('indexes')
        const current = await request<HistoryIndex | undefined>(indexes.get(next.rootPath))
        if ((current?.revision ?? null) !== (expected?.revision ?? null)) { await done; return false }
        const kept = historyObjects(next.versions)
        for (const [hash, text] of objects) if (kept.has(hash)) transaction.objectStore('objects').put(text, [next.rootPath, hash])
        removeObjects(transaction, next.rootPath, [...historyObjects(current?.versions ?? []).keys()].filter((hash) => !kept.has(hash)))
        indexes.put(next)
        const all = await request<HistoryIndex[]>(indexes.getAll())
        let total = all.reduce((size, index) => size + index.byteLength, 0)
        for (const index of all.sort((a, b) => a.updatedAt - b.updatedAt)) {
          if (total <= limits.maxTotalBytes) break
          if (index.rootPath === next.rootPath) continue
          indexes.delete(index.rootPath)
          removeObjects(transaction, index.rootPath, historyObjects(index.versions).keys())
          total -= index.byteLength
        }
        await done
        return true
      } catch (error) {
        try { transaction.abort() } catch { /* It may already have aborted. */ }
        await done.catch(() => undefined)
        if (error instanceof DOMException && ['AbortError', 'QuotaExceededError'].includes(error.name)) {
          const failure = new Error(translateBrowser(error.name === 'QuotaExceededError' ? 'historyStorageFull' : 'historySaveFailed'), { cause: error })
          failure.name = error.name
          throw failure
        }
        throw error
      }
    },
    dispose() { disposed = true; lifetime.abort(); void database?.then((db) => db.close()).catch(() => undefined) }
  }
}

/** Embeddings using host callbacks keep history within their mounted instance. */
export function createMemoryHistoryStorage(): HistoryStorage {
  const indexes = new Map<string, HistoryIndex>()
  const objects = new Map<string, Map<string, string>>()
  return {
    async readIndex(root) { return structuredClone(indexes.get(root) ?? null) },
    async readObjects(root, hashes, revision) {
      if (indexes.get(root)?.revision !== revision) return null
      return new Map(hashes.flatMap((hash) => {
      const text = objects.get(root)?.get(hash)
      return text === undefined ? [] : [[hash, text]]
    })) },
    async commit(expected, next, additions, limits) {
      if ((indexes.get(next.rootPath)?.revision ?? null) !== (expected?.revision ?? null)) return false
      const texts = new Map(objects.get(next.rootPath))
      for (const [hash, text] of additions) texts.set(hash, text)
      const kept = historyObjects(next.versions)
      for (const hash of texts.keys()) if (!kept.has(hash)) texts.delete(hash)
      objects.set(next.rootPath, texts)
      indexes.set(next.rootPath, structuredClone(next))
      let total = [...indexes.values()].reduce((size, index) => size + index.byteLength, 0)
      for (const index of [...indexes.values()].sort((a, b) => a.updatedAt - b.updatedAt)) {
        if (total <= limits.maxTotalBytes) break
        if (index.rootPath === next.rootPath) continue
        indexes.delete(index.rootPath); objects.delete(index.rootPath); total -= index.byteLength
      }
      return true
    },
    dispose() { indexes.clear(); objects.clear() }
  }
}

function request<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Version history storage is unavailable'))
  })
}

function completion(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('Version history save was cancelled'))
    transaction.onerror = () => reject(transaction.error ?? new Error('Version history save failed'))
  })
}
