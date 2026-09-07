import type { EmbeddedFileReader } from '@tylina/editor-host/workspace-file-system'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import type { CallbackWorkspaceDatabase } from './callback-database'
import { encodeBase64 } from './bytes'

/** Read through the host; canonical edits and explicit deletions always win. */
export function createEmbeddedWorkspaceFiles(database: CallbackWorkspaceDatabase, reader: EmbeddedFileReader,
  notify: (rootPath: string, paths: string[]) => void) {
  const lifetime = new AbortController()
  const pending = new Map<string, Promise<void>>()
  const directories = new Map<string, Promise<void>>()
  const directoryCache = new Map<string, number>()
  const discover = reader.readDirectory ? async (rootPath: string, path: string, signal?: AbortSignal, refresh = false) => {
    signal?.throwIfAborted()
    lifetime.signal.throwIfAborted()
    const relative = path === rootPath ? '' : createWorkspacePathRelative({ rootPath, path })
    if (relative === null) throw new Error('The directory is outside the workspace')
    if (!refresh && Date.now() - (directoryCache.get(path) ?? 0) < 5000) return
    let request = directories.get(path)
    if (!request) {
      request = (async () => {
        if (!directoryCache.has(path) && directoryCache.size >= 512) throw new Error('Too many directories are open in this workspace')
        const epoch = database.materializationEpoch()
        const entries = await reader.readDirectory!(relative, lifetime.signal)
        const changed = await database.discoverDirectory(path, entries, lifetime.signal, epoch)
        if (epoch !== database.materializationEpoch()) throw new DOMException('The workspace changed during directory discovery', 'AbortError')
        directoryCache.set(path, Date.now())
        if (changed) notify(rootPath, [path])
      })()
      directories.set(path, request)
      void request.finally(() => directories.delete(path)).catch(() => undefined)
    }
    await request
    signal?.throwIfAborted()
  } : undefined
  const read = async (rootPath: string, paths: string[], signal?: AbortSignal) => {
    signal = AbortSignal.any([lifetime.signal, ...signal ? [signal] : []])
    for (const path of new Set(paths)) {
      signal.throwIfAborted()
      const relative = createWorkspacePathRelative({ rootPath, path })
      if (!relative) continue
      const current = await database.readWorkspace(rootPath)
      if (!current || current.files[path] || current.resources[path]) continue
      let request = pending.get(path)
      if (!request) {
        request = (async () => {
          const epoch = database.materializationEpoch()
          const file = await reader.readFile(relative, lifetime.signal)
          lifetime.signal.throwIfAborted()
          if (!file) return
          const added = await database.materialize([{ path: relative, bytes: file.bytes }], lifetime.signal, epoch)
          if (added.length) notify(rootPath, added)
        })()
        pending.set(path, request)
        void request.finally(() => { if (pending.get(path) === request) pending.delete(path) }).catch(() => undefined)
      }
      await request
      signal.throwIfAborted()
    }
    const current = await database.readWorkspace(rootPath)
    return paths.flatMap((path) => current?.files[path]
      ? [{ path, contentsBase64: encodeBase64(new TextEncoder().encode(current.files[path].contents)) }]
      : current?.resources[path] ? [{ path, contentsBase64: current.resources[path].contentsBase64! }] : [])
  }
  return { read, discover, dispose() { lifetime.abort(); pending.clear(); directories.clear(); directoryCache.clear() } }
}
