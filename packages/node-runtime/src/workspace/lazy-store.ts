import { createHash } from 'node:crypto'
import { basename, posix } from 'node:path'
import type { EmbeddedWorkspace } from '@tylina/editor-host/embedded-workspace'
import type { WorkspaceFileSystem, WorkspaceFileStat } from '@tylina/editor-host/workspace-file-system'
import { commitProjectSnapshot, WorkspaceVersionConflict } from './commit'
import { requireWorkspaceRelativePath } from './paths'
import { fileSizeLimit, snapshotFromWorkspace, workspaceFromSnapshot, type WorkspaceFile, type DiskSnapshot } from './snapshot'
import type { NodeWorkspaceStore } from './index'

/** Metadata index plus a bounded materialized working set. Never equate missing bytes with deletion. */
export function createLazyWorkspaceStore(rootPath: string, fs: WorkspaceFileSystem): NodeWorkspaceStore {
  let catalog = new Map<string, WorkspaceFileStat>()
  let loaded = new Map<string, WorkspaceFile>()
  let catalogAt = 0
  let closed = false
  let tail = Promise.resolve()
  const serialize = <T>(action: () => Promise<T>): Promise<T> => {
    const task = tail.then(() => { if (closed) throw new Error('The workspace was closed'); return action() })
    tail = task.then(() => undefined, () => undefined)
    return task
  }
  const digest = () => {
    const hash = createHash('sha256')
    for (const [path, info] of [...catalog].sort(([a], [b]) => a.localeCompare(b))) {
      hash.update(JSON.stringify([path, info.kind, info.kind === 'file' ? info.version : null]))
    }
    return hash.digest('hex')
  }
  const discover = async (signal?: AbortSignal) => {
    if ((await fs.stat('', signal))?.kind !== 'directory') throw new Error('The project directory is missing')
    const next = new Map<string, WorkspaceFileStat>()
    const directories = ['']
    for (let index = 0; index < directories.length; index++) {
      signal?.throwIfAborted()
      const parent = directories[index]
      for (const entry of await fs.readDirectory(parent, signal)) {
        const path = requireWorkspaceRelativePath(posix.join(parent, entry.name))
        if (posix.basename(path) !== entry.name) throw new Error('Invalid filesystem directory entry')
        if (next.size >= 100_000) throw new Error('The directory index exceeds 100,000 entries; select a project subfolder')
        next.set(path, entry)
        if (entry.kind === 'directory') directories.push(path)
      }
    }
    catalog = next; catalogAt = Date.now()
  }
  const materialize = async (path: string, signal?: AbortSignal) => {
    requireWorkspaceRelativePath(path)
    const info = await fs.stat(path, signal)
    if (!info) { loaded.delete(path); catalog.delete(path); return null }
    if (info.kind !== 'file') return null
    if (info.size !== undefined && info.size > fileSizeLimit) throw new Error(`The requested file exceeds 64 MB: ${path}`)
    let file = loaded.get(path)
    if (file?.version !== info.version) {
      const retainedBytes = [...loaded].reduce((size, [key, value]) => size + (key === path ? 0 : value.bytes.length), 0)
      if ((!file && loaded.size >= 4096) || (info.size !== undefined && retainedBytes + info.size > 128 * 1024 * 1024)) {
        throw new Error('The loaded document dependencies exceed the memory limit')
      }
      const result = await fs.readFile(path, signal)
      if (!result) { loaded.delete(path); catalog.delete(path); return null }
      const total = retainedBytes + result.bytes.byteLength
      if (result.bytes.byteLength > fileSizeLimit || total > 128 * 1024 * 1024 || (!loaded.has(path) && loaded.size >= 4096)) {
        throw new Error('The loaded document dependencies exceed the memory limit')
      }
      const bytes = Buffer.from(result.bytes)
      file = { bytes, hash: createHash('sha256').update(bytes).digest('hex'), version: result.version, mode: 0o666 }
      loaded.set(path, file)
    }
    catalog.set(path, { ...info, version: file.version })
    return file
  }
  const refresh = async (force = false, signal?: AbortSignal) => {
    if (force || Date.now() - catalogAt > 5000) await discover(signal)
    for (const path of [...loaded.keys()]) await materialize(path, signal)
  }
  const snapshot = (): DiskSnapshot => ({ files: new Map(loaded),
    folders: new Set([...catalog].filter(([, info]) => info.kind === 'directory').map(([path]) => path)), revision: digest() })
  const read = async (selection?: Pick<EmbeddedWorkspace, 'mainFile' | 'activeFile'>, signal?: AbortSignal) => {
    signal?.throwIfAborted()
    await refresh(false, signal)
    for (const path of new Set([selection?.mainFile, selection?.activeFile])) if (path) await materialize(path, signal)
    const state = snapshot()
    const workspace = workspaceFromSnapshot(rootPath, state, selection)
    workspace.name = basename(rootPath)
    workspace.filePaths = [...catalog].filter(([, info]) => info.kind === 'file').map(([path]) => path).sort()
    return { revision: state.revision, workspace }
  }
  return {
    rootPath,
    read: (selection, signal) => serialize(() => read(selection, signal)),
    readIfChanged: (etag, selection, signal) => serialize(async () => {
      const result = await read(selection, signal)
      return etag === `"${result.revision}"` ? null : result
    }),
    readFile: (path, signal) => serialize(async () => {
      const file = await materialize(path, signal)
      return file ? { bytes: Uint8Array.from(file.bytes), version: file.version } : null
    }),
    save: (workspace, expectedRevision, signal) => serialize(async () => {
      signal?.throwIfAborted()
      await refresh(true, signal)
      if (digest() !== expectedRevision) throw new WorkspaceVersionConflict()
      if (!Array.isArray(workspace.filePaths)) throw new Error('A partial workspace must retain its file index')
      const retained = new Set(workspace.filePaths.map(requireWorkspaceRelativePath))
      const desired = snapshotFromWorkspace(workspace)
      // An index is discovery metadata, never an instruction to invent or rename unknown bytes.
      for (const path of retained) if (catalog.get(path)?.kind !== 'file' && !desired.files.has(path)) {
        throw new Error(`Read the file contents before copying or moving it: ${path}`)
      }
      // Explicit tree deletion is the only way to remove a file that has never been materialized.
      for (const [path, info] of catalog) if (info.kind === 'file' && !retained.has(path)) await materialize(path, signal)
      const before = snapshot()
      for (const [path, file] of before.files) {
        if (!desired.files.has(path) && retained.has(path)) desired.files.set(path, file)
      }
      // New files must not overwrite an unobserved disk entry.
      for (const path of desired.files.keys()) if (!before.files.has(path) && catalog.has(path)) {
        throw new WorkspaceVersionConflict()
      }
      await commitProjectSnapshot(rootPath, before, desired, signal)
      loaded = new Map(desired.files)
      await refresh(true, signal)
      return { revision: digest() }
    }),
    async dispose() { closed = true; await tail; catalog.clear(); loaded.clear() }
  }
}
