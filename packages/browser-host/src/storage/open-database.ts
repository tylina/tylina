import { translateBrowser } from '../locale'

export class BrowserStorageError extends Error {
  constructor(readonly reason: 'unavailable' | 'blocked' | 'timeout', cause?: unknown) {
    super(translateBrowser(reason === 'blocked' ? 'storageBlocked' : reason === 'timeout' ? 'storageTimeout' : 'storageUnavailable'), { cause })
    this.name = 'BrowserStorageError'
  }
}

/** An abandoned opening must never perform an upgrade or keep a late connection alive. */
export function openBrowserDatabase(name: string, version: number, options: {
  upgrade(database: IDBDatabase, transaction: IDBTransaction, event: IDBVersionChangeEvent): void
  onVersionChange?(): void
  signal?: AbortSignal
  timeoutMs?: number
}): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => fail(new BrowserStorageError('timeout')), options.timeoutMs ?? 10_000)
    const cleanup = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', abort) }
    const fail = (error: unknown) => {
      if (settled) return
      settled = true; cleanup(); reject(error)
    }
    const abort = () => fail(options.signal?.reason ?? new DOMException('Storage opening cancelled', 'AbortError'))
    options.signal?.addEventListener('abort', abort, { once: true })
    if (options.signal?.aborted) { abort(); return }
    let opening: IDBOpenDBRequest
    try { opening = indexedDB.open(name, version) }
    catch (error) { fail(new BrowserStorageError('unavailable', error)); return }
    opening.onblocked = () => fail(new BrowserStorageError('blocked'))
    opening.onerror = () => fail(new BrowserStorageError('unavailable', opening.error))
    opening.onupgradeneeded = (event) => {
      if (settled) { opening.transaction?.abort(); return }
      try { options.upgrade(opening.result, opening.transaction!, event) }
      catch (error) { opening.transaction?.abort(); fail(new BrowserStorageError('unavailable', error)) }
    }
    opening.onsuccess = () => {
      const db = opening.result
      if (settled) { db.close(); return }
      settled = true; cleanup()
      db.onversionchange = () => { db.close(); options.onVersionChange?.() }
      resolve(db)
    }
  })
}
