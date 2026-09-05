import { dirname } from 'node:path'

import type {
  PersistedRecentEntry,
  PersistedWorkspaceOpenResult,
  PersistedWorkspaceRecord
} from '@tylina/editor-host/workspace-persistence'
import { createTypstSourceSummary } from './normalization'
import type { RecoverPersistedWorkspace } from './drafts'
import {
  createDraftDirectoryPath,
  createDraftIdFromRootPath,
  readPersistedDraftWorkspace
} from './drafts'
import {
  createWorkspaceRecordFromFolder,
  createWorkspaceRecordFromTypstFile
} from './workspace-record'
import { mergeRecoveredWorkspace } from './recovery-workspace'

export async function openRecentWorkspaceEntry({
  entry,
  draftsDirPath,
  recoverWorkspace,
  updatedAt
}: {
  entry: PersistedRecentEntry
  draftsDirPath: string
  recoverWorkspace: RecoverPersistedWorkspace
  updatedAt: number
}): Promise<PersistedWorkspaceOpenResult | null> {
  const expectedRootPath = entry.kind === 'file' && entry.mainFilePath
    ? dirname(entry.mainFilePath)
    : entry.rootPath
  const diskWorkspace = entry.kind === 'file' && entry.mainFilePath
    ? await createWorkspaceRecordFromTypstFile(entry.mainFilePath)
    : entry.kind === 'untitled'
      ? await readPersistedDraftWorkspace(
          createDraftDirectoryPath(
            draftsDirPath,
            createDraftIdFromRootPath(entry.rootPath)
          )
        )
      : await createWorkspaceRecordFromFolder(entry.rootPath, entry.mainFilePath)
  const needsRecovery = Boolean(
    entry.mainFilePath &&
    (!diskWorkspace || !diskWorkspace.files[entry.mainFilePath])
  )
  const recoveredWorkspace = needsRecovery && entry.mainFilePath
    ? await recoverWorkspace({
        rootPath: expectedRootPath,
        mainFilePath: entry.mainFilePath
      })
    : null
  const workspace = isExpectedRecovery(
    recoveredWorkspace,
    expectedRootPath,
    entry.mainFilePath
  )
    ? mergeRecoveredWorkspace({
        recovered: recoveredWorkspace,
        disk: diskWorkspace
      })
    : diskWorkspace
  if (!workspace) return null

  const restoredWorkspace = entry.documentFileNavigationPolicy
    ? {
        ...workspace,
        documentFileNavigationPolicy: entry.documentFileNavigationPolicy
      }
    : workspace
  return {
    workspace: restoredWorkspace,
    recentEntry: {
      ...entry,
      contentSummary: createTypstSourceSummary(
        restoredWorkspace.mainFilePath
          ? restoredWorkspace.files[restoredWorkspace.mainFilePath]?.contents
          : undefined
      ),
      updatedAt
    }
  }
}

function isExpectedRecovery(
  workspace: PersistedWorkspaceRecord | null,
  rootPath: string,
  mainFilePath: string | null
): workspace is PersistedWorkspaceRecord {
  return Boolean(
    workspace &&
    mainFilePath &&
    workspace.rootPath === rootPath &&
    workspace.mainFilePath === mainFilePath &&
    workspace.files[mainFilePath]
  )
}
