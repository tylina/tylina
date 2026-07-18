import { lstat, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import type {
  PersistedWorkspaceRecord,
  WorkspaceFolderRefreshRequest,
  WorkspaceTextFileReadRequest
} from '../../shared/workspace-persistence'
import { isPathInsideWorkspace } from './path-boundary'
import { decodeEditableUtf8Text } from './text-content'
import {
  createWorkspaceRecordFromFolder,
  createWorkspaceRecordFromTypstFile
} from './workspace-record'

export async function refreshWorkspaceRecordFromDisk(
  request: WorkspaceFolderRefreshRequest
): Promise<PersistedWorkspaceRecord | null> {
  if (request.scope === 'file' && request.currentMainFilePath) {
    const mainFilePath = resolve(request.currentMainFilePath)
    if (!isPathInsideWorkspace({
      rootPath: request.rootPath,
      path: mainFilePath,
      allowRoot: false
    })) return null
    return createWorkspaceRecordFromTypstFile(mainFilePath)
  }

  const rootPath = resolve(request.rootPath)
  try {
    return await createWorkspaceRecordFromFolder(
      rootPath,
      request.currentMainFilePath,
      request.loadedFilePaths
    )
  } catch {
    return null
  }
}

export async function readWorkspaceTextFileFromDisk(
  request: WorkspaceTextFileReadRequest
): Promise<{ path: string; contents: string } | null> {
  const path = resolve(request.path)
  if (!isPathInsideWorkspace({ rootPath: request.rootPath, path, allowRoot: false })) {
    return null
  }

  const entry = await lstat(path).catch(() => null)
  if (!entry?.isFile()) return null
  const contents = decodeEditableUtf8Text(await readFile(path), path)
  return contents === null ? null : { path, contents }
}
