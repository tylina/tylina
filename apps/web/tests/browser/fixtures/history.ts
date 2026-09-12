import { createBrowserHistory } from '../../../../../packages/browser-host/src/history'
import { createHistoryStorage } from '../../../../../packages/browser-host/src/history/storage'
import { historyObjects } from '../../../../../packages/browser-host/src/history/model'

function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message) }

export async function verifyHistoryStorage() {
  const name = `tylina-test-history-${crypto.randomUUID()}`
  const root = '/drafts/persistent-history'
  const path = `${root}/main.typ`
  const value = (text: string) => ({ rootPath: root, mainFilePath: path, sourceRevision: 0, mode: 'checkpoint' as const,
    files: { [path]: text, [`${root}/shared.typ`]: 'A shared source object.' } })
  const storage = createHistoryStorage(name)
  const first = createBrowserHistory(storage, { limits: { maxEntries: 3 } })
  const second = createBrowserHistory(createHistoryStorage(name), { limits: { maxEntries: 3 } })
  let db: IDBDatabase | undefined
  try {
    await Promise.all([first.api.record(value('First connection.')), second.api.record(value('Second connection.'))])
    assert((await first.api.list(root)).length === 2, 'Concurrent history writes lost an entry')
    const initial = (await first.api.list(root)).at(-1)!
    for (let n = 0; n < 5; n++) await first.api.record(value(`Version ${n}`))
    const index = (await storage.readIndex(root))!
    assert(index.versions.length === 3 && index.versions[0].entry.id === initial.id, 'Retention discarded the first version')
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open(name, 1)
      opening.onsuccess = () => resolve(opening.result)
      opening.onerror = () => reject(opening.error)
    })
    const count = await new Promise<number>((resolve) => {
      const request = db!.transaction('objects').objectStore('objects').count()
      request.onsuccess = () => resolve(request.result)
    })
    assert(count === historyObjects(index.versions).size, 'Unreferenced source objects were not collected')
    const transaction = IDBDatabase.prototype.transaction
    let abort = true
    IDBDatabase.prototype.transaction = function (...args: Parameters<IDBDatabase['transaction']>) {
      const result = transaction.apply(this, args)
      if (this.name === name && args[1] === 'readwrite' && abort) {
        abort = false
        queueMicrotask(() => result.abort())
      }
      return result
    }
    try {
      const failure = await first.api.record(value('A cancelled save.')).then(() => null, (error) => error)
      assert(failure, 'Aborted transaction was reported as saved')
    } finally { IDBDatabase.prototype.transaction = transaction }
    assert((await second.api.read({ rootPath: root, id: index.versions.at(-1)!.entry.id }))?.files[path] === 'Version 4',
      'An aborted save changed the durable version')
    await first.api.record(value('A retried save.'))
    const latest = (await first.api.list(root))[0]
    const reopened = createBrowserHistory(createHistoryStorage(name))
    try {
      assert((await reopened.api.read({ rootPath: root, id: latest.id }))?.files[path] === 'A retried save.', 'History did not survive reopening')
      assert(await reopened.api.read({ rootPath: '/another-workspace', id: latest.id }) === null, 'History crossed workspace roots')
    } finally { reopened.dispose() }
    return { concurrent: true, bounded: true, deduplicated: true, atomicAbort: true, retry: true, reopened: true, isolated: true }
  } finally {
    first.dispose(); second.dispose(); db?.close()
    indexedDB.deleteDatabase(name)
  }
}
