import { basename, dirname, resolve } from 'pathe'
import { FileError, type Context, type FileInfo } from '@earendil-works/pi-agent-core'
import { openAgentDatabase } from '../database'

type FileRecord = FileInfo & { scope: string; parent: string; content: string | null; next: number }
type Usage = { scope: string; bytes: number; files: number }
const request = <T>(value: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  value.onsuccess = () => resolve(value.result); value.onerror = () => reject(value.error)
})
const partRange = (id: string) => IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER])
const rootRecord = (scope: string): FileRecord => ({ scope, name: '', path: '/', parent: '/',
  kind: 'directory', size: 0, mtimeMs: 0, content: null, next: 0 })

/** Pi owns JSONL encoding. IndexedDB appends byte chunks without rewriting the full conversation. */
export function createPiFileDatabase(name: string, scope: string, maxBytes = 64 * 1024 * 1024) {
  let opening: Promise<IDBDatabase> | null = null, disposed = false
  const open = () => {
    if (disposed) return Promise.reject(new Error('The Pi session store was closed'))
    if (!opening) {
      opening = openAgentDatabase(name).then((db) => {
        db.onversionchange = () => { db.close(); opening = null }
        if (disposed) { db.close(); throw new Error('The Pi session store was closed') }
        return db
      }).catch((error) => { opening = null; throw error })
    }
    return opening
  }
  const transact = async <T>(mode: IDBTransactionMode, context: Context,
    operation: (tx: IDBTransaction) => Promise<T>): Promise<T> => {
    context.abortSignal?.throwIfAborted()
    const db = await open()
    context.abortSignal?.throwIfAborted()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['sessions', 'piFiles', 'piChunks', 'piUsage'], mode)
      let result: T, failure: unknown
      const abort = () => { failure = context.abortSignal?.reason; try { tx.abort() } catch { /* Already committed. */ } }
      context.abortSignal?.addEventListener('abort', abort, { once: true })
      const cleanup = () => context.abortSignal?.removeEventListener('abort', abort)
      tx.oncomplete = () => { cleanup(); resolve(result) }
      tx.onabort = () => { cleanup(); reject(failure ?? tx.error ?? new Error('Pi session storage failed')) }
      tx.onerror = () => undefined
      const perform = async () => {
        if (mode === 'readwrite' && !await request(tx.objectStore('sessions').getKey(scope))) {
          throw new FileError('not_found', 'This conversation was deleted. Close it before continuing.')
        }
        return operation(tx)
      }
      perform().then((value) => { result = value }, (error) => {
        failure = error
        try { tx.abort() } catch { /* A request failure may already have aborted the transaction. */ }
      })
    })
  }
  const read = async (tx: IDBTransaction, path: string): Promise<FileRecord | undefined> =>
    path === '/' ? rootRecord(scope) : request(tx.objectStore('piFiles').get([scope, path]))
  const requireFile = async (tx: IDBTransaction, path: string): Promise<FileRecord> => {
    const file = await read(tx, path)
    if (!file) throw new FileError('not_found', 'Pi session file was not found', path)
    if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > maxBytes) {
      throw new FileError('invalid', 'The Pi session file has an invalid size', path)
    }
    return file
  }
  const usage = async (tx: IDBTransaction): Promise<Usage> =>
    await request(tx.objectStore('piUsage').get(scope)) ?? { scope, bytes: 0, files: 0 }
  const account = (tx: IDBTransaction, current: Usage) => {
    if (current.bytes > maxBytes || current.files > 1024) {
      throw new FileError('permission_denied', 'This Pi conversation reached its storage limit. Start a new conversation.')
    }
    tx.objectStore('piUsage').put(current)
  }
  const mkdir = async (tx: IDBTransaction, path: string, recursive: boolean, current: Usage): Promise<void> => {
    const existing = await read(tx, path)
    if (existing) {
      if (existing.kind !== 'directory') throw new FileError('not_directory', 'A session path is not a directory', path)
      return
    }
    const parent = dirname(path)
    if (recursive) await mkdir(tx, parent, true, current)
    else if ((await requireFile(tx, parent)).kind !== 'directory') {
      throw new FileError('not_directory', 'A session path is not a directory', parent)
    }
    tx.objectStore('piFiles').put({ scope, path, parent, name: basename(path), kind: 'directory',
      size: 0, mtimeMs: Date.now(), content: null, next: 0 } satisfies FileRecord)
    current.files++
  }
  const removeFile = (tx: IDBTransaction, file: FileRecord, current: Usage) => {
    if (file.content) tx.objectStore('piChunks').delete(partRange(file.content))
    tx.objectStore('piFiles').delete([scope, file.path])
    current.bytes -= file.size; current.files--
  }
  return {
    absolute: (path: string) => resolve('/', path),
    info: (path: string, context: Context) => transact('readonly', context, (tx) => requireFile(tx, path)),
    list: (path: string, context: Context) => transact('readonly', context, async (tx): Promise<FileInfo[]> => {
      if ((await requireFile(tx, path)).kind !== 'directory') throw new FileError('not_directory', 'Not a session directory', path)
      return request(tx.objectStore('piFiles').index('parent').getAll([scope, path]))
    }),
    lines: (path: string, maxLines: number, context: Context) => transact('readonly', context, async (tx) => {
      const file = await requireFile(tx, path)
      if (!file.content) throw new FileError('is_directory', 'Not a session file', path)
      if (maxLines !== Infinity && (!Number.isSafeInteger(maxLines) || maxLines < 0)) {
        throw new FileError('invalid', 'Invalid session line limit', path)
      }
      if (maxLines === 0) return []
      const decoder = new TextDecoder(), lines: string[] = []
      let pending = ''
      return new Promise<string[]>((resolve, reject) => {
        const cursor = tx.objectStore('piChunks').openCursor(partRange(file.content!))
        cursor.onerror = () => reject(cursor.error)
        cursor.onsuccess = () => {
          const item = cursor.result
          pending += item ? decoder.decode(item.value.data, { stream: true }) : decoder.decode()
          let end: number
          while (lines.length < maxLines && (end = pending.indexOf('\n')) >= 0) {
            lines.push(pending.slice(0, end)); pending = pending.slice(end + 1)
          }
          if (!item && pending && lines.length < maxLines) lines.push(pending)
          if (!item || lines.length >= maxLines) resolve(lines)
          else item.continue()
        }
      })
    }),
    bytes: (path: string, context: Context) => transact('readonly', context, async (tx) => {
      const file = await requireFile(tx, path)
      if (!file.content) throw new FileError('is_directory', 'Not a session file', path)
      const parts: { data: Uint8Array }[] = await request(tx.objectStore('piChunks').getAll(partRange(file.content)))
      const bytes = new Uint8Array(file.size)
      let offset = 0
      for (const part of parts) { bytes.set(part.data, offset); offset += part.data.length }
      if (offset !== file.size) throw new FileError('invalid', 'The Pi session file is incomplete', path)
      return bytes
    }),
    write: (path: string, bytes: Uint8Array, append: boolean, context: Context) => transact('readwrite', context, async (tx) => {
      const current = await usage(tx), previous = await read(tx, path)
      if (previous?.kind === 'directory') throw new FileError('is_directory', 'Cannot write a session directory', path)
      await mkdir(tx, dirname(path), true, current)
      if (previous && !append) removeFile(tx, previous, current)
      const file: FileRecord = append && previous ? previous : { scope, path, name: basename(path), parent: dirname(path),
        kind: 'file', size: 0, mtimeMs: 0, content: crypto.randomUUID(), next: 0 }
      if (!append || !previous) current.files++
      current.bytes += bytes.length
      account(tx, current)
      if (bytes.length) tx.objectStore('piChunks').put({ content: file.content, sequence: file.next++, data: bytes })
      file.size += bytes.length; file.mtimeMs = Date.now()
      tx.objectStore('piFiles').put(file)
    }),
    mkdir: (path: string, recursive: boolean, context: Context) => transact('readwrite', context, async (tx) => {
      const current = await usage(tx); await mkdir(tx, path, recursive, current); account(tx, current)
    }),
    rename: (source: string, destination: string, context: Context) => transact('readwrite', context, async (tx) => {
      const file = await requireFile(tx, source)
      if (file.kind !== 'file') throw new FileError('is_directory', 'Only session files can be renamed', source)
      if (source === destination) return
      const current = await usage(tx), previous = await read(tx, destination)
      if (previous?.kind === 'directory') throw new FileError('is_directory', 'Cannot replace a session directory', destination)
      await mkdir(tx, dirname(destination), true, current)
      if (previous) removeFile(tx, previous, current)
      tx.objectStore('piFiles').delete([scope, source])
      tx.objectStore('piFiles').put({ ...file, path: destination, name: basename(destination), parent: dirname(destination), mtimeMs: Date.now() })
      account(tx, current)
    }),
    remove: (path: string, recursive: boolean, force: boolean, context: Context) => transact('readwrite', context, async (tx) => {
      const file = await read(tx, path)
      if (!file) { if (force) return; throw new FileError('not_found', 'Pi session file was not found', path) }
      const current = await usage(tx)
      if (file.kind === 'directory') {
        const entries: FileRecord[] = await request(tx.objectStore('piFiles').index('scope').getAll(scope))
        const prefix = path === '/' ? '/' : path + '/'
        const children = entries.filter((entry) => entry.path.startsWith(prefix))
        if (children.length && !recursive) throw new FileError('invalid', 'The session directory is not empty', path)
        for (const child of children) removeFile(tx, child, current)
      }
      if (path !== '/') removeFile(tx, file, current)
      account(tx, current)
    }),
    close() { disposed = true; void opening?.then((db) => db.close()).catch(() => undefined) }
  }
}
