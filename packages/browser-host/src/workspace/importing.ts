import type { PersistedWorkspaceOpenResult, PersistedRecentEntry, PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathBasename, createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import { isVirtualWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import { addFiles, readFiles } from './bytes'
import { unpackWorkspace } from './archive'
import { entryExists } from './model'

export function recentEntry(workspace: PersistedWorkspaceRecord, label?: string): PersistedRecentEntry {
  return {
    kind: isVirtualWorkspaceRootPath(workspace.rootPath) ? 'untitled' : 'workspace',
    rootPath: workspace.rootPath, mainFilePath: workspace.mainFilePath,
    documentFileNavigationPolicy: workspace.documentFileNavigationPolicy,
    label: label ?? createWorkspacePathBasename(workspace.mainFilePath ?? workspace.rootPath), updatedAt: Date.now()
  }
}

export async function importWorkspace(files: File[]): Promise<PersistedWorkspaceOpenResult> {
  const rootPath = `/workspaces/${crypto.randomUUID()}`
  const workspace: PersistedWorkspaceRecord = {
    rootPath, rootAccess: 'memory', mainFilePath: null, activeSourceFilePath: null,
    files: {}, resources: {}, folders: []
  }
  let label = files[0]?.name ?? 'Workspace'
  let imported = await readFiles(files)
  if (files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')) {
    const archive = await unpackWorkspace(imported[0].bytes)
    imported = archive.files
    workspace.folders = archive.folders.map((path) => createWorkspacePathChild({ rootPath, relativePath: path }))
    // Files may legitimately occupy their declared parent folders, never the same path.
    label = files[0].name.slice(0, -4)
  } else if (files[0]?.webkitRelativePath) {
    label = files[0].webkitRelativePath.split('/')[0]
    imported = imported.map(({ path, bytes }) => ({ path: path.split('/').slice(1).join('/'), bytes }))
  }
  for (const file of imported) {
    const path = createWorkspacePathChild({ rootPath, relativePath: file.path })
    if (entryExists(workspace, path)) throw new Error('A ZIP file conflicts with a directory')
  }
  addFiles(workspace, rootPath, imported)
  const main = createWorkspacePathChild({ rootPath, relativePath: 'main.typ' })
  const typstFiles = Object.keys(workspace.files).filter((path) => path.toLowerCase().endsWith('.typ'))
  workspace.mainFilePath = workspace.files[main] ? main : typstFiles.length === 1 ? typstFiles[0] : null
  workspace.activeSourceFilePath = workspace.mainFilePath
  return { workspace, recentEntry: recentEntry(workspace, label) }
}
