import type { EmbeddedFileReader } from '@tylina/editor-host/workspace-file-system'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import type { CallbackWorkspaceDatabase } from './callback-database'
import { encodeBase64 } from './bytes'
import { createSharedWorkspaceRead } from './shared-read'

/** Read through the host; canonical edits and explicit deletions always win. */
export function createEmbeddedWorkspaceFiles(database: CallbackWorkspaceDatabase, reader: EmbeddedFileReader,
  notify: (rootPath: string, paths: string[]) => void) {
  const lifetime = new AbortController()
  const readFile = createSharedWorkspaceRead()
  const readDirectory = createSharedWorkspaceRead()
  const directoryCache = new Map<string, number>()
  const discover = reader.readDirectory ? async (rootPath: string, path: string, signal?: AbortSignal, refresh = false) => {
    signal = AbortSignal.any([lifetime.signal, ...signal ? [signal] : []])
    signal.throwIfAborted()
    const relative = path === rootPath ? '' : createWorkspacePathRelative({ rootPath, path })
    if (relative === null) throw new Error('The directory is outside the workspace')
    if (!refresh && Date.now() - (directoryCache.get(path) ?? 0) < 5000) return
    await readDirectory(path, signal, async (readSignal) => {
      if (!directoryCache.has(path) && directoryCache.size >= 512) throw new Error('Too many directories are open in this workspace')
      const epoch = database.materializationEpoch()
      const entries = await reader.readDirectory!(relative, readSignal)
      readSignal.throwIfAborted()
      const changed = await database.discoverDirectory(path, entries, readSignal, epoch)
      readSignal.throwIfAborted()
      if (epoch !== database.materializationEpoch()) throw new DOMException('The workspace changed during directory discovery', 'AbortError')
      directoryCache.set(path, Date.now())
      if (changed) notify(rootPath, [path])
    })
  } : undefined
  const read = async (rootPath: string, paths: string[], signal?: AbortSignal) => {
    signal = AbortSignal.any([lifetime.signal, ...signal ? [signal] : []])
    for (const path of new Set(paths)) {
      signal.throwIfAborted()
      const relative = createWorkspacePathRelative({ rootPath, path })
      if (!relative) continue
      const current = await database.readWorkspace(rootPath)
      if (!current || current.files[path] || current.resources[path]) continue
      await readFile(path, signal, async (readSignal) => {
        const epoch = database.materializationEpoch()
        const file = await reader.readFile(relative, readSignal)
        readSignal.throwIfAborted()
        if (!file) return
        const added = await database.materialize([{ path: relative, bytes: file.bytes, mode: file.mode }], readSignal, epoch)
        readSignal.throwIfAborted()
        if (added.length) notify(rootPath, added)
      })
    }
    const current = await database.readWorkspace(rootPath)
    signal.throwIfAborted()
    return paths.flatMap((path) => current?.files[path]
      ? [{ path, contentsBase64: encodeBase64(new TextEncoder().encode(current.files[path].contents)) }]
      : current?.resources[path] ? [{ path, contentsBase64: current.resources[path].contentsBase64! }] : [])
  }
  return { read, discover, dispose() { lifetime.abort(); directoryCache.clear() } }
}
