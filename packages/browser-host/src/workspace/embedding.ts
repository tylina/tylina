import { requireWorkspaceEntryMode } from '@tylina/editor-host/workspace-entry-modes'
import type { EmbeddedWorkspace } from '@tylina/editor-host/embedded-workspace'
import type { PersistedWorkspaceRecord, WorkspaceSessionSaveRequest } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import { createByteResource, decodeBase64, FILE_SIZE_LIMIT, WORKSPACE_SIZE_LIMIT, WORKSPACE_FILE_LIMIT } from './bytes'
import { requireWorkspacePath, validateWorkspace } from './model'

export function readEmbeddedWorkspace(input: EmbeddedWorkspace, rootPath = `/workspaces/${crypto.randomUUID()}`): {
  workspace: PersistedWorkspaceRecord; session: WorkspaceSessionSaveRequest
} {
  if (!input || typeof input.name !== 'string' || !input.files || typeof input.files !== 'object') throw new Error('Invalid embedded workspace')
  const path = (relative: string | null) => relative === null ? null : createWorkspacePathChild({ rootPath, relativePath: relative })
  const workspace: PersistedWorkspaceRecord = { rootPath, rootAccess: 'memory', mainFilePath: path(input.mainFile),
    activeSourceFilePath: path(input.activeFile === undefined ? input.mainFile : input.activeFile),
    entryModes: Object.fromEntries(Object.entries(input.entryModes ?? {}).map(([file, mode]) => [path(file)!, requireWorkspaceEntryMode(mode)])),
    files: {}, resources: {}, folders: input.folders?.map((folder) => path(folder)!) }
  let size = 0
  const check = (bytes: number) => {
    size += bytes
    if (bytes > FILE_SIZE_LIMIT || size > WORKSPACE_SIZE_LIMIT) throw new Error('An embedding allows 64 MB per file and 128 MB per workspace')
  }
  if (Object.keys(input.files).length + Object.keys(input.resources ?? {}).length > WORKSPACE_FILE_LIMIT) throw new Error('An embedding allows 4096 files')
  for (const [relative, contents] of Object.entries(input.files)) {
    if (typeof contents !== 'string') throw new Error('Workspace source must be text')
    check(new TextEncoder().encode(contents).byteLength)
    const filePath = path(relative)!
    workspace.files[filePath] = { path: filePath, contents }
  }
  for (const [relative, bytes] of Object.entries(input.resources ?? {})) {
    if (!(bytes instanceof Uint8Array)) throw new Error('Workspace resources must be Uint8Array bytes')
    check(bytes.byteLength)
    const resourcePath = path(relative)!
    workspace.resources[resourcePath] = createByteResource(resourcePath, bytes)
  }
  validateWorkspace(workspace)
  if (workspace.activeSourceFilePath && !workspace.files[workspace.activeSourceFilePath]) throw new Error('The active source file is missing')
  workspace.filePaths = [...new Set([...(input.filePaths ?? []).map((file) => path(file)!), ...Object.keys(workspace.files), ...Object.keys(workspace.resources)])].sort()
  for (const file of workspace.filePaths) requireWorkspacePath(workspace, file)
  const entry = { kind: 'workspace' as const, rootPath, mainFilePath: workspace.mainFilePath, label: input.name, updatedAt: Date.now() }
  return { workspace, session: {
    version: 2, updatedAt: Date.now(), sidebarCollapsed: workspace.mainFilePath !== null, mode: 'document', recentEntries: [entry],
    currentWorkspace: { workspaceRootPath: rootPath, activeSourceFilePath: workspace.activeSourceFilePath, entry }
  } }
}

export function writeEmbeddedWorkspace(workspace: PersistedWorkspaceRecord, name: string): EmbeddedWorkspace {
  const path = (path: string | null) => path === null ? null : requireWorkspacePath(workspace, path)
  return { name, entryModes: Object.fromEntries(Object.entries(workspace.entryModes ?? {}).map(([file, mode]) => [path(file)!, mode])), mainFile: path(workspace.mainFilePath), activeFile: path(workspace.activeSourceFilePath),
    files: Object.fromEntries(Object.values(workspace.files).map((file) => [path(file.path)!, file.contents])),
    resources: Object.fromEntries(Object.values(workspace.resources).map((resource) => [path(resource.path)!, decodeBase64(resource.contentsBase64!)])),
    folders: workspace.folders?.map((folder) => path(folder)!), filePaths: workspace.filePaths?.map((file) => path(file)!) }
}
