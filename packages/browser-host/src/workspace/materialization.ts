import type { WorkerTransportOptions } from '@tylina/document-intelligence/protocol'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import type { BrowserWorkspaceStore } from './store'
import { containsPath, requireWorkspacePath } from './model'
import { WORKSPACE_FILE_LIMIT } from './bytes'

/** Explicit file operations obtain their entire requested scope before changing or exporting it. */
export function createWorkspaceMaterializer(store: BrowserWorkspaceStore,
  resolveFiles: NonNullable<WorkerTransportOptions['resolveFiles']>, signal: AbortSignal) {
  return async (workspace: PersistedWorkspaceRecord, path = workspace.rootPath) => {
    requireWorkspacePath(workspace, path)
    const requested = [...new Set([...workspace.filePaths ?? [], ...Object.keys(workspace.files),
      ...Object.keys(workspace.resources)])].filter((file) => containsPath(path, file))
    const missing = requested.filter((file) => !workspace.files[file] && !workspace.resources[file])
    if (!missing.length) return workspace
    if (missing.length + Object.keys(workspace.files).length + Object.keys(workspace.resources).length > WORKSPACE_FILE_LIMIT) {
      throw new Error('This operation exceeds the loaded file limit; select a smaller folder')
    }
    // Bounded batches avoid admitting an unbounded host request queue.
    for (let index = 0; index < missing.length; index += 16) {
      signal.throwIfAborted()
      await resolveFiles(workspace.rootPath, missing.slice(index, index + 16), signal)
    }
    signal.throwIfAborted()
    const current = await store.read(workspace.rootPath)
    if (!current) throw new Error('The workspace was closed')
    for (const file of requested) if (!current.files[file] && !current.resources[file]) {
      throw new Error(`The requested file is unavailable: ${requireWorkspacePath(workspace, file)}`)
    }
    return current
  }
}
