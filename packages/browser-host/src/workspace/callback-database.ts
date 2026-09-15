import { decodedBase64ByteLength } from '@tylina/editor-host/base64'
import type { GitObject, GitRepositoryState } from '@tylina/repository'
import type { WorkspaceAddressRecord } from '@tylina/editor-host/workspace-address'
import type { PersistedWorkspaceRecord, WorkspaceSessionSaveRequest } from '@tylina/editor-host/workspace-persistence'
import type { BrowserWorkspaceDatabase } from './database'
import { conflictingPaths, requireWorkspacePath, validateWorkspace } from './model'
import type { EmbeddedWorkspaceRevision, EmbeddedWorkspaceSaveResult, EmbeddedWorkspaceRemovals } from '@tylina/editor-host/embedded-workspace'
import { addFiles, WORKSPACE_SIZE_LIMIT, WORKSPACE_FILE_LIMIT } from './bytes'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import type { WorkspaceDirectoryEntry } from '@tylina/editor-host/workspace-file-system'
import { discoverWorkspaceDirectory } from './directory-discovery'
import { equalWorkspaceEntryModes } from '@tylina/editor-host/workspace-entry-modes'

export interface CallbackWorkspaceDatabase extends BrowserWorkspaceDatabase {
  /** Discover already persisted bytes without saving them back or advancing the host version. */
  materializationEpoch(): number
  materialize(files: { path: string; bytes: Uint8Array; mode?: number }[], signal?: AbortSignal, epoch?: number): Promise<string[]>
  discoverDirectory(path: string, entries: WorkspaceDirectoryEntry[], signal?: AbortSignal, epoch?: number): Promise<boolean>
  /** Admit an already persisted host snapshot; the caller then notifies the shared external-edit coordinator. */
  refresh(workspace: PersistedWorkspaceRecord, revision: EmbeddedWorkspaceRevision): Promise<{
    before: PersistedWorkspaceRecord; workspace: PersistedWorkspaceRecord
  }>
}

function requireRevision(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256) throw new Error('Invalid host workspace revision')
}

/** Host acknowledgment is the commit boundary. Failed callbacks never advance a baseline. */
export function createCallbackWorkspaceDatabase(initial: {
  workspace: PersistedWorkspaceRecord
  session: WorkspaceSessionSaveRequest
  revision?: string
  onSave(workspace: PersistedWorkspaceRecord, context: { revision?: string; removals: EmbeddedWorkspaceRemovals }): Promise<EmbeddedWorkspaceSaveResult | void>
}): CallbackWorkspaceDatabase {
  let git: GitRepositoryState | null = null
  let objects = new Map<string, GitObject>()
  let address: WorkspaceAddressRecord = { rootPath: initial.workspace.rootPath, id: crypto.randomUUID() }
  let workspace = structuredClone(initial.workspace)
  const materialized = new Set([...Object.keys(workspace.files), ...Object.keys(workspace.resources)])
  const removedDirectories = new Set<string>()
  let session = structuredClone(initial.session)
  let revision = initial.revision
  let materializationEpoch = 0
  if (revision !== undefined) requireRevision(revision)
  let tail = Promise.resolve()
  let closed = false
  const requireOpen = () => { if (closed) throw new Error('The embedded workspace was disposed') }
  const requireRoot = (root: string) => {
    if (root !== workspace.rootPath) throw new Error('This embedding owns one workspace. Open another through the host.')
  }
  const serialize = <T>(action: () => Promise<T>): Promise<T> => {
    const result = tail.then(async () => { requireOpen(); return action() })
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  return {
    materializationEpoch: () => materializationEpoch,
    discoverDirectory(path, entries, signal, epoch = materializationEpoch) { return serialize(async () => {
      signal?.throwIfAborted()
      if (epoch !== materializationEpoch) return false
      const next = { ...workspace }
      discoverWorkspaceDirectory(next, path, entries,
        new Set([...materialized].filter((path) => !next.files[path] && !next.resources[path])), removedDirectories)
      const same = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((path, index) => path === b[index])
      if (same(next.filePaths, workspace.filePaths) && same(next.folders, workspace.folders) &&
        equalWorkspaceEntryModes(next.entryModes, workspace.entryModes)) return false
      workspace = next
      return true
    }) },
    materialize(files, signal, epoch = materializationEpoch) { return serialize(async () => {
      signal?.throwIfAborted()
      if (epoch !== materializationEpoch) return []
      const next = structuredClone(workspace)
      const index = next.filePaths
      const added: string[] = []
      for (const file of files) {
        const absolute = createWorkspacePathChild({ rootPath: next.rootPath, relativePath: file.path })
        if (materialized.has(absolute) || next.files[absolute] || next.resources[absolute]) continue
        addFiles(next, next.rootPath, [file], { materialize: true })
        added.push(absolute)
      }
      next.filePaths = [...new Set([...index ?? [], ...next.filePaths ?? []])].sort()
      const total = Object.values(next.files).reduce((sum, file) => sum + new TextEncoder().encode(file.contents).length, 0)
        + Object.values(next.resources).reduce((sum, file) => sum + decodedBase64ByteLength(file.contentsBase64!), 0)
      if (total > WORKSPACE_SIZE_LIMIT || Object.keys(next.files).length + Object.keys(next.resources).length > WORKSPACE_FILE_LIMIT) {
        throw new Error('The loaded document dependencies exceed the memory limit')
      }
      signal?.throwIfAborted()
      workspace = next
      added.forEach((path) => materialized.add(path))
      return added
    }) },
    async readGit(root) { requireOpen(); return root === workspace.rootPath ? structuredClone(git) : null },
    async readGitObject(root, oid) { requireOpen(); return root === workspace.rootPath ? structuredClone(objects.get(oid) ?? null) : null },
    async readAddress(root) { requireOpen(); return root === address.rootPath ? structuredClone(address) : null },
    async findAddress(index, value) { requireOpen(); return address[index] === value ? structuredClone(address) : null },
    async readWorkspace(root) { requireOpen(); return root === workspace.rootPath ? structuredClone(workspace) : null },
    async readSession() { requireOpen(); return structuredClone(session) },
    refresh(next, update) {
      const snapshot = structuredClone(next)
      const versions = { ...update }
      return serialize(async () => {
        if (revision === undefined) throw new Error('External refresh requires versioned host persistence')
        requireRevision(versions.revision)
        if (versions.expectedRevision !== revision || versions.revision === revision) throw new Error('The host workspace revision changed; read the latest host snapshot')
        requireRoot(snapshot.rootPath)
        validateWorkspace(snapshot)
        const before = structuredClone(workspace)
        // EmbeddedWorkspace carries host-owned project bytes and selection, but not
        // the editor-owned document navigation policy. An external refresh must not
        // erase that policy and provoke a metadata-only session write back to the host.
        snapshot.documentFileNavigationPolicy ??= workspace.documentFileNavigationPolicy
        snapshot.diskRevision = crypto.randomUUID()
        workspace = snapshot
        for (const path of snapshot.folders ?? []) removedDirectories.delete(path)
        materializationEpoch++
        // An authoritative host refresh can recreate a formerly deleted file without sending its bytes.
        for (const path of snapshot.filePaths ?? []) if (!snapshot.files[path] && !snapshot.resources[path]) materialized.delete(path)
        for (const path of [...Object.keys(snapshot.files), ...Object.keys(snapshot.resources)]) materialized.add(path)
        revision = versions.revision
        return { before, workspace: structuredClone(workspace) }
      })
    },
    transaction<T>(update: Parameters<BrowserWorkspaceDatabase['transaction']>[0]): Promise<T> {
      return serialize(async () => {
        let nextAddress = structuredClone(address)
        let nextWorkspace = structuredClone(workspace)
        let nextSession = structuredClone(session)
        let nextGit = structuredClone(git)
        const nextObjects = new Map(objects)
        let written = false
        const value = await update({
          async readGit(root) { return root === workspace.rootPath ? structuredClone(nextGit) : null },
          writeGit(next) { requireRoot(next.rootPath); nextGit = structuredClone(next) },
          async readGitObject(root, oid) { return root === workspace.rootPath ? structuredClone(nextObjects.get(oid) ?? null) : null },
          writeGitObject(root, object) { requireRoot(root); nextObjects.set(object.oid, structuredClone(object)) },
          async readAddress(root) { return root === nextAddress.rootPath ? structuredClone(nextAddress) : null },
          writeAddress(next) { requireRoot(next.rootPath); nextAddress = structuredClone(next) },
          async readWorkspace(root) { return root === nextWorkspace.rootPath ? structuredClone(nextWorkspace) : null },
          async hasWorkspace(root) { return root === nextWorkspace.rootPath },
          writeWorkspace(next) { requireRoot(next.rootPath); nextWorkspace = structuredClone(next); written = true },
          removeWorkspace() { throw new Error('Remove the embedding through its host') },
          async readSession() { return structuredClone(nextSession) },
          writeSession(next) { requireRoot(next.currentWorkspace.workspaceRootPath); nextSession = structuredClone(next) }
        })
        const hostWorkspaceChanged = written && hasHostWorkspaceChanged(
          workspace,
          nextWorkspace
        )
        let nextRevision = revision
        if (hostWorkspaceChanged) {
          const paths = (record: PersistedWorkspaceRecord) => new Set([
            ...record.filePaths ?? [], ...Object.keys(record.files), ...Object.keys(record.resources)
          ])
          const retained = paths(nextWorkspace)
          const folders = new Set(nextWorkspace.folders)
          const removals: EmbeddedWorkspaceRemovals = {
            removedFiles: [...paths(workspace)].filter((path) => !retained.has(path)).map((path) => requireWorkspacePath(workspace, path)),
            removedFolders: (workspace.folders ?? []).filter((path) => !folders.has(path)).map((path) => requireWorkspacePath(workspace, path))
          }
          const acknowledgment = await initial.onSave(structuredClone(nextWorkspace), { revision, removals })
          if (revision !== undefined) {
            requireRevision(acknowledgment?.revision)
            nextRevision = acknowledgment.revision
          }
        }
        requireOpen()
        git = nextGit
        objects = nextObjects
        address = nextAddress
        if (hostWorkspaceChanged) {
          const retained = new Set(nextWorkspace.filePaths)
          for (const path of workspace.filePaths ?? []) if (!retained.has(path)) materialized.add(path)
          const folders = new Set(nextWorkspace.folders)
          for (const path of workspace.folders ?? []) if (!folders.has(path)) removedDirectories.add(path)
          for (const path of folders) removedDirectories.delete(path)
          materializationEpoch++
        }
        workspace = nextWorkspace
        for (const path of [...Object.keys(workspace.files), ...Object.keys(workspace.resources)]) materialized.add(path)
        session = nextSession
        revision = nextRevision
        return value as T
      })
    },
    close() { closed = true }
  }
}

/** Selection, editor navigation and diskRevision stay inside the embedding session. */
function hasHostWorkspaceChanged(
  before: PersistedWorkspaceRecord,
  after: PersistedWorkspaceRecord
): boolean {
  return (
    conflictingPaths(before, after).length > 0 ||
    !equalWorkspaceEntryModes(before.entryModes, after.entryModes) ||
    !equalPathSets(before.folders, after.folders) ||
    !equalPathSets(before.filePaths, after.filePaths)
  )
}

function equalPathSets(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined
): boolean {
  const leftSet = new Set(left)
  const rightSet = new Set(right)
  return leftSet.size === rightSet.size &&
    [...leftSet].every((path) => rightSet.has(path))
}
