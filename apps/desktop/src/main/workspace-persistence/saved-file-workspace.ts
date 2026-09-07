import { lstat } from 'node:fs/promises'
import type { PersistedWorkspaceRecord, WorkspaceFolderRefreshRequest } from '@tylina/editor-host/workspace-persistence'
import { materializedWorkspaceFilePaths } from '@tylina/editor-host/workspace-materialized-files'
import { isPathInsideWorkspace } from './path-boundary'
import { createWorkspaceResourceKind, isNodeErrorCode } from './normalization'
import { createWorkspaceRecordFromTypstFile } from './workspace-record'
import { createWorkspaceEntryReader } from './workspace-entry-reader'

/** File scope reads back its managed files without enrolling the surrounding directory. */
export async function readSavedFileWorkspace(workspace: PersistedWorkspaceRecord): Promise<PersistedWorkspaceRecord> {
  const current = await readManagedFileWorkspace({ rootPath: workspace.rootPath, currentMainFilePath: workspace.mainFilePath,
    loadedFilePaths: materializedWorkspaceFilePaths(workspace), filePaths: workspace.filePaths,
    resourcePaths: Object.keys(workspace.resources) })
  if (!current) throw new Error('Saved workspace could not be read back from disk')
  return { ...workspace, ...current }
}

/** Watcher refresh has the same File scope: only materialized entries read content bytes. */
export async function readManagedFileWorkspace(request: WorkspaceFolderRefreshRequest): Promise<PersistedWorkspaceRecord | null> {
  if (!request.currentMainFilePath) return null
  const workspace = await createWorkspaceRecordFromTypstFile(request.currentMainFilePath)
  if (!workspace) return null
  workspace.rootPath = request.rootPath
  const loaded = new Set([request.currentMainFilePath, ...request.loadedFilePaths ?? []])
  const resources = new Set(request.resourcePaths ?? [])
  const paths = new Set([...loaded, ...request.filePaths ?? [], ...resources])
  const index = new Set([request.currentMainFilePath])
  const readEntry = createWorkspaceEntryReader(request.rootPath)
  for (const path of paths) {
    if (!isPathInsideWorkspace({ rootPath: request.rootPath, path, allowRoot: false })) {
      throw new Error('Managed file is outside the workspace root')
    }
    if (path === request.currentMainFilePath) continue
    const metadata = await lstat(path).catch((error) => { if (isNodeErrorCode(error, 'ENOENT')) return null; throw error })
    if (!metadata?.isFile()) continue
    if (!loaded.has(path) && resources.has(path)) {
      workspace.resources[path] = { path, kind: createWorkspaceResourceKind(path) ?? 'other' }
      continue
    }
    const entry = await readEntry(path, loaded.has(path))
    if (!entry) continue
    if (entry.kind === 'text') {
      if (entry.contents !== undefined) workspace.files[path] = { path, contents: entry.contents }
      index.add(path)
    } else {
      workspace.resources[path] = { path, kind: createWorkspaceResourceKind(path) ?? 'other',
        ...(entry.contentsBase64 !== undefined ? { contentsBase64: entry.contentsBase64 } : {}) }
    }
  }
  workspace.filePaths = [...index]
  return workspace
}
