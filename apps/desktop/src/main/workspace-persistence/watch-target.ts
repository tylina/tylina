import { mkdir, stat } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'

import type { WorkspaceFolderChangedEvent } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import {
  createVirtualWorkspacePath,
  readPersistedDraftWorkspaceId
} from '@tylina/editor-host/virtual-workspace-path'
import { createDraftDirectoryPath } from './drafts'

export interface WorkspaceWatchTarget {
  watchRootPath: string
  createChangedEvent(changedPaths: string[] | null): WorkspaceFolderChangedEvent | null
}

export async function createWorkspaceWatchTarget({
  rootPath,
  draftsDirPath
}: {
  rootPath: string
  draftsDirPath: string
}): Promise<WorkspaceWatchTarget> {
  const draftId = readPersistedDraftWorkspaceId(rootPath)
  if (draftId) {
    const physicalRootPath = createDraftDirectoryPath(draftsDirPath, draftId)
    await mkdir(physicalRootPath, { recursive: true })
    return {
      watchRootPath: physicalRootPath,
      createChangedEvent: (changedPaths) =>
        createDraftChangedEvent({
          virtualRootPath: rootPath,
          physicalRootPath,
          changedPaths
        })
    }
  }

  const normalizedRootPath = resolve(rootPath)
  const rootStats = await stat(normalizedRootPath).catch(() => null)
  if (rootStats?.isFile()) {
    const watchedFileKey = createWorkspacePathKey(normalizedRootPath)
    return {
      watchRootPath: dirname(normalizedRootPath),
      createChangedEvent: (changedPaths) => {
        if (changedPaths === null) {
          return { rootPath: normalizedRootPath }
        }
        const containsWatchedFile = changedPaths.some(
          (path) => createWorkspacePathKey(path) === watchedFileKey
        )
        return containsWatchedFile
          ? { rootPath: normalizedRootPath, changedPaths: [normalizedRootPath] }
          : null
      }
    }
  }

  return {
    watchRootPath: normalizedRootPath,
    createChangedEvent: (changedPaths) => ({
      rootPath: normalizedRootPath,
      ...(changedPaths ? { changedPaths } : {})
    })
  }
}

function createDraftChangedEvent({
  virtualRootPath,
  physicalRootPath,
  changedPaths
}: {
  virtualRootPath: string
  physicalRootPath: string
  changedPaths: string[] | null
}): WorkspaceFolderChangedEvent | null {
  if (changedPaths === null) {
    return { rootPath: virtualRootPath }
  }

  const virtualChangedPaths = changedPaths.flatMap((path) => {
    const relativePath = relative(physicalRootPath, path)
    if (!relativePath || relativePath === 'metadata.json') return []
    return [createVirtualWorkspacePath({
      rootPath: virtualRootPath,
      relativePath: relativePath.split(sep).join('/')
    })]
  })
  return virtualChangedPaths.length > 0
    ? { rootPath: virtualRootPath, changedPaths: virtualChangedPaths }
    : null
}
