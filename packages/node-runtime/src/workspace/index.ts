import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import type { WorkspaceDirectoryEntry, WorkspaceFileContent, WorkspaceFileSystem } from '@tylina/editor-host/workspace-file-system'
import { createLazyWorkspaceStore } from './lazy-store'
import { WorkspaceMemoryBudget } from './memory-budget'
import { createNodeWorkspaceFileSystem } from './file-system'
import type { EmbeddedWorkspace, EmbeddedWorkspaceRemovals } from '@tylina/editor-host/embedded-workspace'
import { commitProjectSnapshot, WorkspaceVersionConflict } from './commit'
import { readProjectSnapshot, snapshotFromWorkspace, workspaceFromSnapshot, type DiskSnapshot } from './snapshot'

export interface NodeWorkspaceSnapshot { revision: string; workspace: EmbeddedWorkspace }
export interface NodeWorkspaceStore {
  readFile?(path: string, signal?: AbortSignal): Promise<WorkspaceFileContent | null>
  readDirectory?(path: string, signal?: AbortSignal): Promise<WorkspaceDirectoryEntry[]>
  readonly rootPath: string
  read(selection?: Pick<EmbeddedWorkspace, 'mainFile' | 'activeFile'>, signal?: AbortSignal): Promise<NodeWorkspaceSnapshot>
  readIfChanged(etag: string | undefined, selection?: Pick<EmbeddedWorkspace, 'mainFile' | 'activeFile'>, signal?: AbortSignal): Promise<NodeWorkspaceSnapshot | null>
  save(workspace: EmbeddedWorkspace, expectedRevision: string, signal?: AbortSignal, removals?: EmbeddedWorkspaceRemovals): Promise<{ revision: string }>
  dispose(): Promise<void>
}

async function createStore(rootPath: string): Promise<NodeWorkspaceStore> {
  const identity = await lstat(rootPath, { bigint: true })
  let cached: DiskSnapshot | undefined
  let closed = false
  let tail = Promise.resolve()
  const serialize = <T>(work: () => Promise<T>) => {
    const run = tail.then(() => { if (closed) throw new Error('The document project is closed'); return work() })
    tail = run.then(() => undefined, () => undefined)
    return run
  }
  const read = async () => {
    const current = await lstat(rootPath, { bigint: true })
    if (!current.isDirectory() || current.dev !== identity.dev || current.ino !== identity.ino) throw new Error('The document project directory changed')
    cached = await readProjectSnapshot(rootPath, cached); return cached
  }
  return {
    rootPath,
    read(selection) { return serialize(async () => {
      const snapshot = await read()
      return { revision: snapshot.revision, workspace: workspaceFromSnapshot(rootPath, snapshot, selection) }
    }) },
    readIfChanged(etag, selection) { return serialize(async () => {
      const snapshot = await read()
      return etag === `"${snapshot.revision}"` ? null :
        { revision: snapshot.revision, workspace: workspaceFromSnapshot(rootPath, snapshot, selection) }
    }) },
    save(workspace, expectedRevision, signal) {
      const desired = snapshotFromWorkspace(workspace)
      return serialize(async () => {
        signal?.throwIfAborted()
        const current = await read()
        // A lost acknowledgement may be retried only when every intended byte is already on disk.
        if (current.revision === desired.revision) return { revision: current.revision }
        if (current.revision !== expectedRevision) throw new WorkspaceVersionConflict()
        try { await commitProjectSnapshot(rootPath, current, desired, signal) }
        finally { cached = undefined }
        const after = await read()
        if (after.revision !== desired.revision) throw new WorkspaceVersionConflict()
        return { revision: after.revision }
      })
    },
    async dispose() { closed = true; await tail; cached = undefined }
  }
}

/** One owner per canonical host directory; sessions sharing a directory share its write queue. */
export function createNodeWorkspacePool(options: { lazy?: boolean; maxCachedBytes?: number } = {}) {
  if (!options.lazy && options.maxCachedBytes !== undefined) throw new Error('A shared memory budget requires lazy workspace stores')
  const memory = new WorkspaceMemoryBudget(options.maxCachedBytes)
  interface Entry { store: Promise<NodeWorkspaceStore>; leases: number; pinned: boolean; closing?: Promise<void> }
  const roots = new Map<string, Entry>()
  let closed = false
  const open = async (path: string, fileSystem: WorkspaceFileSystem | undefined, ownership: 'pin' | 'lease') => {
    if (closed || !isAbsolute(path)) throw new Error('An open native document project requires an absolute host directory')
    const root = await realpath(path)
    for (;;) {
      if (closed) throw new Error('The document project owner is closed')
      let entry = roots.get(root)
      if (entry?.closing) { await entry.closing.catch(() => undefined); continue }
      if (!entry) {
        if (roots.size >= 32) throw new Error('Too many document projects are open in this Harness instance')
        entry = { store: options.lazy ? Promise.resolve(createLazyWorkspaceStore(root, fileSystem ?? createNodeWorkspaceFileSystem(root), memory)) : createStore(root),
          leases: 0, pinned: false }
        roots.set(root, entry)
      }
      if (ownership === 'pin') entry.pinned = true
      else entry.leases++
      return { root, entry }
    }
  }
  const close = (root: string, entry: Entry) => entry.closing ??= (async () => {
    try { await (await entry.store).dispose() }
    finally { if (roots.get(root) === entry) roots.delete(root) }
  })()
  return {
    /** Keep a project until the pool closes. Use acquire for independently owned views. */
    async get(path: string, fileSystem?: WorkspaceFileSystem): Promise<NodeWorkspaceStore> {
      const { root, entry } = await open(path, fileSystem, 'pin')
      try {
        const store = await entry.store
        if (closed) throw new Error('The document project owner is closed')
        return store
      } catch (error) {
        await close(root, entry).catch(() => undefined)
        throw error
      }
    },
    async acquire(path: string, fileSystem?: WorkspaceFileSystem) {
      const { root, entry } = await open(path, fileSystem, 'lease')
      let released = false
      const release = async () => {
        if (released) return
        released = true
        if (--entry.leases === 0 && !entry.pinned) await close(root, entry)
      }
      try {
        const store = await entry.store
        if (closed) throw new Error('The document project owner is closed')
        return { store, release }
      } catch (error) { await release().catch(() => undefined); throw error }
    },
    async dispose() {
      closed = true
      await Promise.allSettled([...roots].map(([root, entry]) => close(root, entry)))
      roots.clear()
    }
  }
}

export { requireWorkspaceRelativePath, nativeWorkspacePath, checkWorkspacePath } from './paths'
export { createNodeWorkspaceFileSystem } from './file-system'
export { importNodeWorkspaceEntries } from './import'
export { loadTylinaMcpWorkspaceSnapshot } from './inspection'
export { createNodeWorkspaceFileCommands, type NodeWorkspaceFileChange, type NodeWorkspaceDirectoryChange } from './file-commands'

export { WorkspaceVersionConflict } from './commit'
