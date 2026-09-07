import { realpath } from 'node:fs/promises'
import { createNodeWorkspaceFileSystem } from '@tylina/node-runtime/workspace'
import type { WorkspaceDirectoryEntry, WorkspaceFileContent } from '@tylina/editor-host/workspace-file-system'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import type { WorkspacePathActionRequest } from '@tylina/editor-host/workspace-persistence'
import { requireWorkspacePathActionTarget } from './path-actions'

/** A single bounded, version-checked read. Physical paths and draft storage stay in the host. */
export async function readWorkspaceFileContent(request: WorkspacePathActionRequest, draftsDirPath: string): Promise<WorkspaceFileContent | null> {
  if (!request || typeof request.rootPath !== 'string' || typeof request.path !== 'string') {
    throw new Error('Invalid workspace file read request')
  }
  const relative = createWorkspacePathRelative({ rootPath: request.rootPath, path: request.path })
  if (!relative) throw new Error('Workspace file is outside its root')
  const root = requireWorkspacePathActionTarget({ request: { rootPath: request.rootPath, path: request.rootPath }, draftsDirPath })
  // A selected workspace may use an OS alias; the scoped reader subsequently rejects symlink entries.
  const filesystem = createNodeWorkspaceFileSystem(await realpath(root))
  return filesystem.readFile(relative)
}

/** Metadata only: direct children, no recursive scan or content probes. */
export async function readWorkspaceDirectoryEntries(request: WorkspacePathActionRequest, draftsDirPath: string): Promise<WorkspaceDirectoryEntry[]> {
  if (!request || typeof request.rootPath !== 'string' || typeof request.path !== 'string') throw new Error('Invalid workspace directory read request')
  const relative = createWorkspacePathRelative({ rootPath: request.rootPath, path: request.path })
  if (relative === null) throw new Error('Workspace directory is outside its root')
  const root = requireWorkspacePathActionTarget({ request: { rootPath: request.rootPath, path: request.rootPath }, draftsDirPath })
  return createNodeWorkspaceFileSystem(await realpath(root)).readDirectory(relative)
}
