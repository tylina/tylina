import { decodedBase64ByteLength } from '@tylina/editor-host/base64'
import type { RepositoryReader } from '@tylina/repository'
import type { BrowserWorkspaceStore } from './store'
import type { RepositoryCheckout } from '@tylina/editor-host/workspace-address'
import { createWorkspacePathChild, createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { addFiles, encodeBase64, WORKSPACE_FILE_LIMIT, WORKSPACE_SIZE_LIMIT } from './bytes'

export function isLightweightCheckout(remote?: RepositoryCheckout | null) {
  return Boolean(remote?.directory || remote?.dependenciesOnly)
}

/** Remote discovery only fills never-materialized files. Deleted/edited files are never fetched over. */
export function createRemoteWorkspaceFiles(store: BrowserWorkspaceStore, reader: RepositoryReader) {
  const lifetime = new AbortController()
  const read = async (rootPath: string, paths: string[], signal: AbortSignal = lifetime.signal) => {
    signal = AbortSignal.any([signal, lifetime.signal])
    const address = await store.database.readAddress(rootPath), remote = address?.checkout
    if (!remote || !isLightweightCheckout(remote)) return []
    const catalog = new Map(remote.files.map((file) => [file.path, file]))
    const downloaded: { path: string; bytes: Uint8Array<ArrayBuffer> }[] = []
    const materialized = new Set(remote.materialized)
    const before = await store.database.readWorkspace(rootPath)
    if (!before) return []
    for (const path of new Set(paths)) {
      const relative = createWorkspacePathRelative({ rootPath, path })
      if (!relative || !catalog.has(relative) || materialized.has(relative) || before.files[path] || before.resources[path]) continue
      signal.throwIfAborted()
      downloaded.push({ path: relative, bytes: await reader.readFile(remote, relative, signal) })
    }
    signal.throwIfAborted()
    const accepted = await store.database.transaction(async (transaction) => {
      const current = await transaction.readWorkspace(rootPath), latest = await transaction.readAddress(rootPath)
      if (!current || latest?.checkout?.commit !== remote.commit) return []
      const known = new Set(latest.checkout.materialized)
      const added = downloaded.filter((file) => {
        const absolute = createWorkspacePathChild({ rootPath, relativePath: file.path })
        return !known.has(file.path) && !current.files[absolute] && !current.resources[absolute]
      })
      let size = Object.values(current.files).reduce((sum, file) => sum + new TextEncoder().encode(file.contents).length, 0)
        + Object.values(current.resources).reduce((sum, file) => sum + decodedBase64ByteLength(file.contentsBase64!), 0)
      for (const file of added) size += file.bytes.length
      if (size > WORKSPACE_SIZE_LIMIT || Object.keys(current.files).length + Object.keys(current.resources).length + added.length > WORKSPACE_FILE_LIMIT) {
        throw new Error('The document dependencies exceed the workspace size limit')
      }
      signal.throwIfAborted()
      if (added.length) {
        addFiles(current, rootPath, added, { materialize: true })
        added.forEach((file) => known.add(file.path))
        transaction.writeWorkspace(current)
        transaction.writeAddress({ ...latest, checkout: { ...latest.checkout, materialized: [...known] } })
      }
      return added
    })
    if (accepted.length) store.notifyExternalChange({ rootPath, changedPaths: accepted.map((file) => createWorkspacePathChild({ rootPath, relativePath: file.path })) })
    // Another worker can have completed the same download. Return current bytes, never the older network copy.
    const current = await store.database.readWorkspace(rootPath)
    if (!current) return []
    return paths.flatMap((path) => current.files[path] ? [{ path, contentsBase64: encodeBase64(new TextEncoder().encode(current.files[path].contents)) }]
      : current.resources[path] ? [{ path, contentsBase64: current.resources[path].contentsBase64! }] : [])
  }
  return { read, dispose() { lifetime.abort() } }
}
