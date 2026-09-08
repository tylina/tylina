import { chmod, lstat, mkdir, rmdir, unlink } from 'node:fs/promises'
import { writeAtomicBufferFile, writeNewAtomicBufferFile } from '../atomic-file'
import { checkWorkspacePath, isFileError, nativeWorkspacePath } from './paths'
import { readProjectFile, type DiskSnapshot, type WorkspaceFile } from './snapshot'
import { requireWorkspaceEntryMode } from '@tylina/editor-host/workspace-entry-modes'

export class WorkspaceVersionConflict extends Error {
  constructor() { super('The project changed on disk. Receive the external changes before saving again.'); this.name = 'WorkspaceVersionConflict' }
}

interface AppliedChange { path: string; before: WorkspaceFile | null; after?: WorkspaceFile | null }
interface RemovedDirectory { path: string; mode: number }
const sameFile = (a: WorkspaceFile | null | undefined, b: WorkspaceFile | null | undefined) => a?.hash === b?.hash
const publications = new Map<string, Promise<void>>()

/** Per-file atomic publication, preceded by a complete conflict check. Failed batches attempt guarded rollback. */
export function commitProjectSnapshot(root: string, before: DiskSnapshot, desired: DiskSnapshot, signal?: AbortSignal): Promise<void> {
  // All Node owners in this process share publication, including separate standalone connections and workspace stores.
  const operation = (publications.get(root) ?? Promise.resolve()).then(() => publishSnapshot(root, before, desired, signal))
  const settled = operation.then(() => undefined, () => undefined)
  publications.set(root, settled)
  void settled.then(() => { if (publications.get(root) === settled) publications.delete(root) })
  return operation
}

async function publishSnapshot(root: string, before: DiskSnapshot, desired: DiskSnapshot, signal?: AbortSignal): Promise<void> {
  const changed = [...new Set([...before.files.keys(), ...desired.files.keys()])]
    .filter((path) => !sameFile(before.files.get(path), desired.files.get(path))).sort()
  const addedFolders = [...desired.folders].filter((path) => !before.folders.has(path)).sort((a, b) => a.length - b.length)
  const removedFolders = [...before.folders].filter((path) => !desired.folders.has(path)).sort((a, b) => b.length - a.length)
  for (const path of [...changed, ...addedFolders, ...removedFolders]) await checkWorkspacePath(root, path)
  for (const path of changed) {
    signal?.throwIfAborted()
    const current = await readProjectFile(root, path)
    if (!sameFile(current, before.files.get(path))) throw new WorkspaceVersionConflict()
    // Filesystem readers need not expose native permission bits; rollback uses the actual host metadata.
    if (current) before.files.set(path, current)
  }
  const applied: AppliedChange[] = [], created: string[] = [], removed: RemovedDirectory[] = []
  try {
    for (const path of addedFolders) {
      signal?.throwIfAborted(); await checkWorkspacePath(root, path)
      const mode = desired.folderModes?.get(path)
      // Retain owner access until the directory's files and children have been populated.
      await mkdir(nativeWorkspacePath(root, path), mode === undefined ? undefined : { mode: requireWorkspaceEntryMode(mode) | 0o700 })
      created.push(path)
    }
    for (const path of changed) {
      signal?.throwIfAborted()
      const previous = before.files.get(path) ?? null
      const next = desired.files.get(path)
      if (!sameFile(await readProjectFile(root, path), previous)) throw new WorkspaceVersionConflict()
      const nativePath = nativeWorkspacePath(root, path)
      if (!next) await unlink(nativePath)
      else if (previous) await writeAtomicBufferFile(nativePath, next.bytes)
      else if (await writeNewAtomicBufferFile(nativePath, next.bytes, next.creationMode) !== 'written') throw new WorkspaceVersionConflict()
      // Publication already changed the disk. A failed readback must remain in
      // the recovery report, but cannot authorize overwriting an unknown version.
      const change: AppliedChange = { path, before: previous }
      applied.push(change)
      const actual = await readProjectFile(root, path)
      if (!sameFile(actual, next)) throw new Error(`The project changed immediately after writing ${path}; inspect the disk before retrying`)
      change.after = actual
    }
    for (const path of removedFolders) {
      signal?.throwIfAborted(); await checkWorkspacePath(root, path)
      const nativePath = nativeWorkspacePath(root, path)
      const info = await lstat(nativePath)
      await rmdir(nativePath); removed.push({ path, mode: info.mode & 0o777 })
    }
    for (const path of [...created].reverse()) {
      const mode = desired.folderModes?.get(path)
      if (mode !== undefined) await chmod(nativeWorkspacePath(root, path), mode)
    }
  } catch (error) {
    const incomplete: string[] = []
    for (const { path, mode } of removed.reverse()) {
      try {
        await checkWorkspacePath(root, path)
        const nativePath = nativeWorkspacePath(root, path)
        await mkdir(nativePath, { mode })
        // mkdir applies the process umask; restore the observed ordinary bits exactly.
        await chmod(nativePath, mode)
      }
      catch { incomplete.push(path) }
    }
    for (const change of applied.reverse()) {
      try {
        if (change.after === undefined) throw new Error('Publication could not be verified')
        const actual = await readProjectFile(root, change.path)
        if (actual?.version !== change.after?.version) throw new Error('File changed after publication')
        const nativePath = nativeWorkspacePath(root, change.path)
        if (!change.before) await unlink(nativePath)
        else if (!actual) {
          if (await writeNewAtomicBufferFile(nativePath, change.before.bytes, change.before.mode) !== 'written') throw new Error('File was recreated externally')
        } else await writeAtomicBufferFile(nativePath, change.before.bytes)
      } catch { incomplete.push(change.path) }
    }
    for (const path of created.reverse()) {
      try { await checkWorkspacePath(root, path); await rmdir(nativeWorkspacePath(root, path)) }
      catch (failure) { if (!isFileError(failure, 'ENOENT')) incomplete.push(path) }
    }
    if (incomplete.length) throw new Error(`The save did not complete and some files could not be restored or verified: ${incomplete.join(', ')}. Inspect the disk before retrying.`, { cause: error })
    throw error
  }
}
