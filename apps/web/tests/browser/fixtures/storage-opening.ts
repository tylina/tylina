import { createHistoryStorage } from '../../../../../packages/browser-host/src/history/storage'

export async function verifyHistoryOpenRetry() {
  const name = `tylina-test-open-${crypto.randomUUID()}`
  const storage = createHistoryStorage(name)
  const original = IDBFactory.prototype.open
  IDBFactory.prototype.open = function (...args: Parameters<typeof original>) {
    if (args[0] === name) throw new DOMException('Site storage denied', 'SecurityError')
    return original.apply(this, args)
  }
  try {
    const error = await storage.readIndex('/test').then(() => null, (error: unknown) => error)
    if (!error) throw new Error('Denied storage was reported as available')
  } finally { IDBFactory.prototype.open = original }
  try {
    if (await storage.readIndex('/test') !== null) throw new Error('Unexpected history')
    return true
  } finally { storage.dispose(); indexedDB.deleteDatabase(name) }
}

export async function verifyBlockedOpening() {
  const { openBrowserDatabase, BrowserStorageError } = await import('../../../../../packages/browser-host/src/storage/open-database')
  const name = `tylina-test-blocked-${crypto.randomUUID()}`
  const blocker = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(name, 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('original')
    opening.onsuccess = () => resolve(opening.result)
    opening.onerror = () => reject(opening.error)
  })
  let abandonedUpgrade = false
  const error = await openBrowserDatabase(name, 2, { upgrade() { abandonedUpgrade = true } }).then(() => null, (error: unknown) => error)
  blocker.close()
  if (!(error instanceof BrowserStorageError) || error.reason !== 'blocked') throw new Error('Blocked opening did not return an actionable error')
  const next = await openBrowserDatabase(name, 2, { upgrade(db) { db.createObjectStore('next') } })
  try {
    if (abandonedUpgrade || !next.objectStoreNames.contains('original') || !next.objectStoreNames.contains('next')) {
      throw new Error('Abandoned opening changed the database or prevented retry')
    }
    return true
  } finally { next.close(); indexedDB.deleteDatabase(name) }
}
