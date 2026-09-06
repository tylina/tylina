import { createPiFileSystem } from '../../../../../packages/browser-host/src/agent/pi/files'
import { createAgentSessionStorage, type StoredAgentSession } from '../../../../../packages/browser-host/src/agent/storage'

const context = { abortSignal: undefined, value: () => undefined }
const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: Error }): T => {
  if (!result.ok) throw result.error
  return result.value
}
export async function verifyPiStorage() {
  const name = crypto.randomUUID(), scope = crypto.randomUUID()
  const original: StoredAgentSession = { version: 1, revision: 1, id: scope, rootPath: '/workspace',
    connectionId: crypto.randomUUID(), title: '旧会话', model: 'test-model', updatedAt: 1,
    outcome: { status: 'completed', error: null }, messages: [{ role: 'user', content: '保留原始会话' }], journal: [] }
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(`${name}-agent-sessions`, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('sessions', { keyPath: 'id' }).put(original)
      db.createObjectStore('summaries', { keyPath: 'id' }).createIndex('workspace', ['rootPath', 'connectionId'])
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => { request.result.close(); resolve() }
  })
  const sessions = createAgentSessionStorage(name)
  const migrated = await sessions.read(scope)
  const fs = createPiFileSystem(name, scope, 256), second = createPiFileSystem(name, scope, 256)
  const other = createPiFileSystem(name, crypto.randomUUID(), 256)
  try {
    const bytes = new TextEncoder().encode('中文\nsecond\nlast')
    unwrap(await fs.writeFile('/sessions/a.jsonl', bytes.slice(0, 1), context))
    unwrap(await fs.appendFile('/sessions/a.jsonl', bytes.slice(1), context))
    const lines = unwrap(await fs.readTextLines('/sessions/a.jsonl', { maxLines: 1 }, context))
    const text = unwrap(await fs.readTextFile('/sessions/a.jsonl', context))
    const isolated = unwrap(await other.exists('/sessions/a.jsonl', context))
    unwrap(await fs.writeFile('/sessions/concurrent', '', context))
    for (const result of await Promise.all(Array.from({ length: 20 }, (_, index) =>
      (index % 2 ? fs : second).appendFile('/sessions/concurrent', `${index},`, context)))) unwrap(result)
    const concurrent = unwrap(await fs.readTextFile('/sessions/concurrent', context)).split(',').filter(Boolean).map(Number)
    const oversized = await fs.appendFile('/sessions/a.jsonl', new Uint8Array(256), context)
    const afterFailure = unwrap(await fs.readTextFile('/sessions/a.jsonl', context))
    unwrap(await fs.writeFile('/sessions/old', 'replace me', context))
    unwrap(await fs.renameFile('/sessions/a.jsonl', '/sessions/old', context))
    const renamed = unwrap(await fs.readTextFile('/sessions/old', context))
    const previous = unwrap(await fs.exists('/sessions/a.jsonl', context))
    await sessions.remove(scope)
    const removed = await sessions.read(scope)
    const files = unwrap(await fs.listDir('/', context))
    const staleWrite = await second.appendFile('/sessions/old', 'resurrected', context)
    return { migrated, original, lines, text, isolated, concurrent, failed: !oversized.ok,
      afterFailure, renamed, previous, removed, files, staleWrite: staleWrite.ok }
  } finally { await fs.cleanup(context); await second.cleanup(context); await other.cleanup(context); sessions.dispose() }
}

export async function verifyPiStorageFaults() {
  const name = crypto.randomUUID(), id = crypto.randomUUID()
  const sessions = createAgentSessionStorage(name), fs = createPiFileSystem(name, id)
  await sessions.save({ version: 1, revision: 0, id, rootPath: '/workspace', connectionId: crypto.randomUUID(),
    title: 'Storage faults', model: 'test-model', updatedAt: 1, outcome: { status: 'idle', error: null }, messages: [], journal: [] })
  const put = IDBObjectStore.prototype.put
  try {
    unwrap(await fs.writeFile('/receipt', 'durable', context))
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === 'piChunks') throw new DOMException('Injected browser quota failure', 'QuotaExceededError')
      return put.apply(this, args)
    }
    const quota = await fs.writeFile('/new/child', 'must roll back directories and usage', context)
    const replace = await fs.writeFile('/receipt', 'must keep the previous content', context)
    IDBObjectStore.prototype.put = put
    const afterQuota = unwrap(await fs.readTextFile('/receipt', context))
    const directory = unwrap(await fs.exists('/new', context))
    const controller = new AbortController()
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      const result = put.apply(this, args)
      if (this.name === 'piChunks') controller.abort(new Error('Stop while the transaction is active'))
      return result
    }
    const aborted = await fs.appendFile('/receipt', 'cancelled', { ...context, abortSignal: controller.signal })
    IDBObjectStore.prototype.put = put
    const afterAbort = unwrap(await fs.readTextFile('/receipt', context))
    unwrap(await fs.appendFile('/receipt', ' again', context))
    const continued = unwrap(await fs.readTextFile('/receipt', context))
    return { quota: quota.ok, replace: replace.ok, afterQuota, directory, aborted: aborted.ok, afterAbort, continued }
  } finally { IDBObjectStore.prototype.put = put; await fs.cleanup(context); sessions.dispose() }
}

export async function verifyBlockedPiMigration() {
  const name = crypto.randomUUID()
  const old = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(`${name}-agent-sessions`, 1)
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore('sessions', { keyPath: 'id' })
      opening.result.createObjectStore('summaries', { keyPath: 'id' }).createIndex('workspace', ['rootPath', 'connectionId'])
    }
    opening.onsuccess = () => resolve(opening.result); opening.onerror = () => reject(opening.error)
  })
  const sessions = createAgentSessionStorage(name)
  try {
    const failure = await sessions.read(crypto.randomUUID()).then(() => '', (error: Error) => error.message)
    old.close()
    const retry = await sessions.list('/workspace')
    return { failure, retry }
  } finally { old.close(); sessions.dispose() }
}
