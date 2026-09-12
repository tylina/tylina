import { join } from 'node:path'

import type { AppLocale } from '@tylina/editor-host/locale'
import {
  findHelpDocument,
  type HelpDocumentId
} from '@tylina/editor-host/help-documents'
import type { PersistedWorkspaceOpenResult } from '@tylina/editor-host/workspace-persistence'
import { createTypstSourceSummary } from '../workspace-persistence/normalization'
import { createWorkspaceRecordFromFolder } from '../workspace-persistence/workspace-record'

export async function createHelpDocumentOpenResult({
  rootPath,
  documentId,
  workspaceLabel,
  now = Date.now
}: {
  rootPath: string
  documentId: HelpDocumentId
  workspaceLabel: string
  now?: () => number
}): Promise<PersistedWorkspaceOpenResult | null> {
  const document = findHelpDocument(documentId)
  if (!document) {
    return null
  }

  const mainFilePath = join(rootPath, document.fileName)
  try {
    const workspace = await createWorkspaceRecordFromFolder(rootPath, mainFilePath)
    if (
      !workspace ||
      workspace.mainFilePath !== mainFilePath ||
      !workspace.files[mainFilePath]
    ) {
      return null
    }

    return {
      workspace,
      recentEntry: {
        kind: 'workspace',
        rootPath,
        mainFilePath,
        label: workspaceLabel,
        contentSummary: createTypstSourceSummary(workspace.files[mainFilePath].contents),
        updatedAt: now()
      }
    }
  } catch {
    return null
  }
}

export function resolveHelpDocumentsRootPath({
  isPackaged,
  appPath,
  resourcesPath,
  locale
}: {
  isPackaged: boolean
  appPath: string
  resourcesPath: string
  locale: AppLocale
}): string {
  return isPackaged
    ? join(resourcesPath, 'help', locale)
    : join(appPath, '..', '..', 'resources', 'help', locale)
}
