import { lstat, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import type {
  PersistedWorkspaceRecord,
  WorkspaceFolderRefreshRequest,
  WorkspaceFolderRefreshResult,
  WorkspaceTextFileReadRequest
} from '@tylina/editor-host/workspace-persistence'
import { isPathInsideWorkspace } from './path-boundary'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { readManagedFileWorkspace } from './saved-file-workspace'
import {
  createWorkspaceRecordFromFolder
} from './workspace-record'

export async function refreshWorkspaceRecordFromDisk(
  request: WorkspaceFolderRefreshRequest
): Promise<WorkspaceFolderRefreshResult> {
  const rootPath = resolve(request.rootPath)
  const currentMainFilePath = request.currentMainFilePath
    ? resolve(request.currentMainFilePath)
    : null
  try {
    if (request.scope === 'file' && request.currentMainFilePath) {
      const mainFilePath = resolve(request.currentMainFilePath)
      if (!isPathInsideWorkspace({
        rootPath: request.rootPath,
        path: mainFilePath,
        allowRoot: false
      })) return { status: 'unavailable' }
      const workspace = await readManagedFileWorkspace({ ...request, currentMainFilePath: mainFilePath })
      if (workspace) return { status: 'available', workspace }
      return await pathExists(mainFilePath)
        ? { status: 'unavailable' }
        : { status: 'main-missing', mainFilePath }
    }
    const record = await createWorkspaceRecordFromFolder(
      rootPath,
      currentMainFilePath,
      request.loadedFilePaths
    )
    // AI tools commonly replace a file as unlink + create. Do not accept the
    // short missing interval as a new disk baseline: the directory watcher
    // remains attached and the create event will provide the complete snapshot.
    if (!record) return { status: 'unavailable' }
    if (currentMainFilePath && !record.files[currentMainFilePath]) {
      return await pathExists(currentMainFilePath)
        ? { status: 'unavailable' }
        : { status: 'main-missing', mainFilePath: currentMainFilePath }
    }
    return { status: 'available', workspace: record }
  } catch {
    if (currentMainFilePath && !await pathExists(currentMainFilePath)) {
      return { status: 'main-missing', mainFilePath: currentMainFilePath }
    }
    return { status: 'unavailable' }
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

async function pathExists(path: string): Promise<boolean> {
  return Boolean(await lstat(path).catch(() => null))
}
