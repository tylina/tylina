import { resolve } from 'node:path'

import type { WorkspacePathActionRequest } from '@tylina/editor-host/workspace-persistence'
import {
  createVirtualWorkspaceRelativePath,
  isVirtualWorkspaceRootPath,
  readPersistedDraftWorkspaceId
} from '@tylina/editor-host/virtual-workspace-path'
import { createDraftDirectoryPath, createDraftStoragePath } from './drafts'
import { isPathInsideWorkspace } from './path-boundary'

export function resolveWorkspacePathActionTarget({
  request,
  draftsDirPath
}: {
  request: WorkspacePathActionRequest
  draftsDirPath: string
}): string | null {
  if (!request.rootPath || !request.path) return null
  const draftId = readPersistedDraftWorkspaceId(request.rootPath)
  if (draftId) {
    const directoryPath = createDraftDirectoryPath(draftsDirPath, draftId)
    if (request.path === request.rootPath) return directoryPath
    const relativePath = createVirtualWorkspaceRelativePath({
      rootPath: request.rootPath,
      path: request.path
    })
    if (relativePath === null) return null
    return createDraftStoragePath({
      dirPath: directoryPath,
      rootPath: request.rootPath,
      virtualPath: request.path
    })
  }

  if (
    isVirtualWorkspaceRootPath(request.rootPath) ||
    !isPathInsideWorkspace({
      rootPath: request.rootPath,
      path: request.path,
      allowRoot: true
    })
  ) {
    return null
  }
  return resolve(request.path)
}

export function requireWorkspacePathActionTarget({
  request,
  draftsDirPath
}: {
  request: WorkspacePathActionRequest
  draftsDirPath: string
}): string {
  const target = resolveWorkspacePathActionTarget({ request, draftsDirPath })
  if (!target) throw new Error('Workspace path action is outside its workspace')
  return target
}
