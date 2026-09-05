import { lstat } from 'node:fs/promises'

import type {
  WorkspaceFolderRefreshRequest,
  WorkspaceFolderRefreshResult,
  WorkspaceMainFileRestoreResult,
  WorkspaceSaveRequest,
  WorkspaceTextFileReadRequest
} from '@tylina/editor-host/workspace-persistence'
import { readPersistedDraftWorkspaceId } from '@tylina/editor-host/virtual-workspace-path'
import { normalizeWorkspaceRecord } from './normalization'
import {
  createDraftDirectoryPath,
  createDraftStoragePath,
  readPersistedDraftWorkspace,
  restoreMissingPersistedDraftMainFile
} from './drafts'
import { restoreMissingExternalWorkspaceMainFile } from './durability'
import {
  readWorkspaceTextFileFromDisk,
  refreshWorkspaceRecordFromDisk
} from './workspace-snapshot'

export function createWorkspaceDiskController(draftsDirPath: string): {
  refresh(request: WorkspaceFolderRefreshRequest): Promise<WorkspaceFolderRefreshResult>
  restore(request: WorkspaceSaveRequest): Promise<WorkspaceMainFileRestoreResult>
  readText(request: WorkspaceTextFileReadRequest): ReturnType<
    typeof readWorkspaceTextFileFromDisk
  >
} {
  return {
    async refresh(request) {
      const draftId = readPersistedDraftWorkspaceId(request.rootPath)
      if (!draftId) return refreshWorkspaceRecordFromDisk(request)
      const workspace = await readPersistedDraftWorkspace(
        createDraftDirectoryPath(draftsDirPath, draftId)
      )
      if (workspace) return { status: 'available', workspace }
      const dirPath = createDraftDirectoryPath(draftsDirPath, draftId)
      const mainStoragePath = request.currentMainFilePath
        ? createDraftStoragePath({
            dirPath,
            rootPath: request.rootPath,
            virtualPath: request.currentMainFilePath
          })
        : null
      if (
        request.currentMainFilePath &&
        mainStoragePath &&
        !await lstat(mainStoragePath).catch(() => null)
      ) {
        return {
          status: 'main-missing',
          mainFilePath: request.currentMainFilePath
        }
      }
      return { status: 'unavailable' }
    },
    async restore(request) {
      const workspace = normalizeWorkspaceRecord(request.workspace)
      const baseline = normalizeWorkspaceRecord(request.baseline)
      if (!workspace || !baseline) {
        throw new Error('Invalid main file recovery request')
      }
      return readPersistedDraftWorkspaceId(workspace.rootPath)
        ? restoreMissingPersistedDraftMainFile({
            draftsDirPath,
            workspace,
            baseline
          })
        : restoreMissingExternalWorkspaceMainFile({
            workspace,
            baseline,
            scope: request.scope
          })
    },
    readText: readWorkspaceTextFileFromDisk
  }
}
