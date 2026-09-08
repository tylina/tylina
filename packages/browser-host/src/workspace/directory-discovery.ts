import { requireWorkspaceEntryMode } from '@tylina/editor-host/workspace-entry-modes'
import type { WorkspaceDirectoryEntry } from '@tylina/editor-host/workspace-file-system'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathChild, createWorkspacePathBasename, createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { requireWorkspacePath } from './model'

/** Add discovery metadata without replacing canonical edits or inferring deletions. */
export function discoverWorkspaceDirectory(workspace: PersistedWorkspaceRecord, directory: string,
  entries: WorkspaceDirectoryEntry[], deletedFiles: ReadonlySet<string>, deletedFolders: ReadonlySet<string>) {
  requireWorkspacePath(workspace, directory)
  if (!Array.isArray(entries) || entries.length > 4096) throw new Error('The requested directory exceeds 4096 entries')
  const files = new Set([...workspace.filePaths ?? [], ...Object.keys(workspace.files), ...Object.keys(workspace.resources)])
  const folders = new Set(workspace.folders)
  const children = new Set<string>()
  for (const entry of entries) {
    if (!entry || typeof entry.name !== 'string' || !['file', 'directory'].includes(entry.kind)) throw new Error('Invalid directory entry')
    const path = createWorkspacePathChild({ rootPath: directory, relativePath: entry.name })
    if (createWorkspacePathBasename(path) !== entry.name || children.has(path)) throw new Error('Invalid directory entry name')
    children.add(path)
    if ([...deletedFolders].some((rootPath) => createWorkspacePathRelative({ rootPath, path }) !== null)) continue
    if (entry.kind === 'file') {
      if (!deletedFiles.has(path) && !folders.has(path)) {
        files.add(path)
        if (entry.mode !== undefined) workspace.entryModes = { ...workspace.entryModes, [path]: requireWorkspaceEntryMode(entry.mode) }
      }
    } else if (!files.has(path) && !workspace.files[path] && !workspace.resources[path]) {
      folders.add(path)
      if (entry.mode !== undefined) workspace.entryModes = { ...workspace.entryModes, [path]: requireWorkspaceEntryMode(entry.mode) }
    }
  }
  if (files.size + folders.size > 16_384) throw new Error('The directory index exceeds its metadata limit')
  workspace.filePaths = [...files].sort()
  workspace.folders = [...folders].sort()
}
