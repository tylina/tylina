import { lstat, readFile } from 'node:fs/promises'
import type { PersistedWorkspaceRecord, WorkspaceFolderRefreshRequest } from '@tylina/editor-host/workspace-persistence'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { isPathInsideWorkspace } from './path-boundary'
import { createWorkspaceResourceKind } from './normalization'
import { createWorkspaceRecordFromTypstFile } from './workspace-record'

/** File scope reads back its managed files without enrolling the surrounding directory. */
export async function readSavedFileWorkspace(workspace: PersistedWorkspaceRecord): Promise<PersistedWorkspaceRecord> {
  const files: PersistedWorkspaceRecord['files'] = {}
  for (const path of Object.keys(workspace.files)) {
    if (!isPathInsideWorkspace({ rootPath: workspace.rootPath, path, allowRoot: false })) {
      throw new Error('Saved file is outside the workspace root')
    }
    const contents = decodeEditableUtf8Text(await readFile(path), path)
    if (contents === null) throw new Error(`Saved file is no longer UTF-8 text: ${path}`)
    files[path] = { path, contents }
  }
  return { ...workspace, rootAccess: 'filesystem', files,
    filePaths: [...new Set([...(workspace.filePaths ?? []), ...Object.keys(files)])] }
}

/** Watcher refresh has the same File scope: the main file and explicitly enrolled companions. */
export async function readManagedFileWorkspace(request: WorkspaceFolderRefreshRequest): Promise<PersistedWorkspaceRecord | null> {
  if (!request.currentMainFilePath) return null
  const workspace = await createWorkspaceRecordFromTypstFile(request.currentMainFilePath)
  if (!workspace) return null
  workspace.rootPath = request.rootPath
  const loaded = new Set([request.currentMainFilePath, ...request.loadedFilePaths ?? []])
  const resources = new Set(request.resourcePaths ?? [])
  const paths = new Set([...loaded, ...request.filePaths ?? [], ...resources])
  const index = new Set([request.currentMainFilePath])
  for (const path of paths) {
    if (!isPathInsideWorkspace({ rootPath: request.rootPath, path, allowRoot: false })) {
      throw new Error('Managed file is outside the workspace root')
    }
    if (path === request.currentMainFilePath) continue
    const metadata = await lstat(path).catch(() => null)
    if (!metadata?.isFile()) continue
    if (!loaded.has(path) && !resources.has(path)) { index.add(path); continue }
    if (metadata.size > 64 * 1024 * 1024) throw new Error('Managed file exceeds 64 MB')
    const bytes = await readFile(path)
    const contents = decodeEditableUtf8Text(bytes, path)
    if (contents !== null) { workspace.files[path] = { path, contents }; index.add(path) }
    else workspace.resources[path] = { path, kind: createWorkspaceResourceKind(path) ?? 'other', contentsBase64: bytes.toString('base64') }
  }
  workspace.filePaths = [...index]
  return workspace
}
