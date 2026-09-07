import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import type { EmbeddedWorkspace } from '@tylina/editor-host/embedded-workspace'
import type { WorkspaceFileSystem } from '@tylina/editor-host/workspace-file-system'
import { commitProjectSnapshot, WorkspaceVersionConflict } from './commit'
import { requireWorkspaceRelativePath } from './paths'
import { fileSizeLimit, snapshotFromWorkspace, workspaceFromSnapshot, type WorkspaceFile, type DiskSnapshot } from './snapshot'
import type { NodeWorkspaceStore } from './index'
import { WorkspaceDirectoryIndex } from './directory-index'

/** Metadata index plus a bounded materialized working set. Never equate missing bytes with deletion. */
export function createLazyWorkspaceStore(rootPath: string, fs: WorkspaceFileSystem): NodeWorkspaceStore {
  const index = new WorkspaceDirectoryIndex(fs)
  const catalog = index.entries
  let loaded = new Map<string, WorkspaceFile>()
  let closed = false
  let tail = Promise.resolve()
  const serialize = <T>(action: () => Promise<T>): Promise<T> => {
    const task = tail.then(() => { if (closed) throw new Error('The workspace was closed'); return action() })
    tail = task.then(() => undefined, () => undefined)
    return task
  }
  const digest = () => index.revision
  const materialize = async (path: string, signal?: AbortSignal) => {
    requireWorkspaceRelativePath(path)
    const info = await fs.stat(path, signal)
    if (!info) { loaded.delete(path); index.forget(path); return null }
    if (info.kind !== 'file') return null
    if (info.size !== undefined && info.size > fileSizeLimit) throw new Error(`The requested file exceeds 64 MB: ${path}`)
    let file = loaded.get(path)
    if (file?.version !== info.version) {
      const retainedBytes = [...loaded].reduce((size, [key, value]) => size + (key === path ? 0 : value.bytes.length), 0)
      if ((!file && loaded.size >= 4096) || (info.size !== undefined && retainedBytes + info.size > 128 * 1024 * 1024)) {
        throw new Error('The loaded document dependencies exceed the memory limit')
      }
      const result = await fs.readFile(path, signal)
      if (!result) { loaded.delete(path); index.forget(path); return null }
      const total = retainedBytes + result.bytes.byteLength
      if (result.bytes.byteLength > fileSizeLimit || total > 128 * 1024 * 1024 || (!loaded.has(path) && loaded.size >= 4096)) {
        throw new Error('The loaded document dependencies exceed the memory limit')
      }
      const bytes = Buffer.from(result.bytes)
      file = { bytes, hash: createHash('sha256').update(bytes).digest('hex'), version: result.version, mode: 0o666 }
      loaded.set(path, file)
    }
    index.observeEntry(path, { ...info, version: file.version })
    return file
  }
  const refresh = async (force = false, signal?: AbortSignal) => {
    await index.refresh(force, signal)
    // A directory listing is partial discovery, not evidence that a known file was deleted.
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
    readDirectory: (path, signal) => serialize(() => index.readDirectory(path, signal)),
    read: (selection, signal) => serialize(() => read(selection, signal)),
    readIfChanged: (etag, selection, signal) => serialize(async () => {
      const result = await read(selection, signal)
      return etag === `"${result.revision}"` ? null : result
    }),
    readFile: (path, signal) => serialize(async () => {
      const file = await materialize(path, signal)
      return file ? { bytes: Uint8Array.from(file.bytes), version: file.version } : null
    }),
    save: (workspace, expectedRevision, signal, removals = { removedFiles: [], removedFolders: [] }) => serialize(async () => {
      signal?.throwIfAborted()
      await refresh(true, signal)
      if (digest() !== expectedRevision) throw new WorkspaceVersionConflict()
      if (!Array.isArray(workspace.filePaths)) throw new Error('A partial workspace must retain its file index')
      const retained = new Set(workspace.filePaths.map(requireWorkspaceRelativePath))
      const desired = snapshotFromWorkspace(workspace)
      if (!Array.isArray(removals?.removedFiles) || !Array.isArray(removals.removedFolders) ||
        removals.removedFiles.length + removals.removedFolders.length > 8192) throw new Error('Invalid workspace removals')
      const removedFiles = new Set(removals.removedFiles.map(requireWorkspaceRelativePath))
      const removedFolders = new Set(removals.removedFolders.map(requireWorkspaceRelativePath))
      for (const path of removedFiles) {
        if (retained.has(path) || desired.files.has(path)) throw new Error(`A removed file is still present in the workspace: ${path}`)
        if (catalog.get(path)?.kind !== 'file') throw new WorkspaceVersionConflict()
      }
      for (const path of removedFolders) {
        if (desired.folders.has(path)) throw new Error(`A removed folder is still present in the workspace: ${path}`)
        if (catalog.get(path)?.kind !== 'directory') throw new WorkspaceVersionConflict()
      }
      // An index is discovery metadata, never an instruction to invent or rename unknown bytes.
      for (const path of retained) if (catalog.get(path)?.kind !== 'file' && !desired.files.has(path)) {
        throw new Error(`Read the file contents before copying or moving it: ${path}`)
      }
      // Only explicit removals can delete bytes; metadata discovery may be incomplete or still in flight.
      for (const path of removedFiles) await materialize(path, signal)
      const before = snapshot()
      for (const [path, file] of before.files) {
        if (!desired.files.has(path) && !removedFiles.has(path)) desired.files.set(path, file)
      }
      for (const path of before.folders) if (!removedFolders.has(path)) desired.folders.add(path)
      // New files must not overwrite an unobserved disk entry.
      for (const path of desired.files.keys()) if (!before.files.has(path) && catalog.has(path)) {
        throw new WorkspaceVersionConflict()
      }
      await commitProjectSnapshot(rootPath, before, desired, signal)
      index.changed()
      loaded = new Map(desired.files)
      for (const path of desired.folders) {
        const info = await fs.stat(path, signal)
        if (info) index.observeEntry(path, info)
      }
      await refresh(true, signal)
      return { revision: digest() }
    }),
    async dispose() { closed = true; await tail; index.clear(); loaded.clear() }
  }
}
