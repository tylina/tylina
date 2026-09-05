import type { PersistedWorkspaceOpenResult } from '@tylina/editor-host/workspace-persistence'
import type { AppLocale } from '@tylina/editor-host/locale'
import { translate } from '@tylina/editor-host/locale'
import {
  HELP_EXTERNAL_URLS,
  type HelpDocumentId
} from '@tylina/editor-host/help-documents'
import {
  createHelpDocumentOpenResult,
  resolveHelpDocumentsRootPath
} from './service'

export interface HelpDocumentActions {
  openDocument(documentId: HelpDocumentId, locale: AppLocale): Promise<void>
  openWebsite(): void
  openFeedback(): void
}

export function createHelpDocumentActions({
  isPackaged,
  appPath,
  resourcesPath,
  openExternal,
  showDocument,
  reportError = console.error
}: {
  isPackaged: boolean
  appPath: string
  resourcesPath: string
  openExternal(url: string): Promise<unknown>
  showDocument(result: PersistedWorkspaceOpenResult): void
  reportError?(message: string, error?: unknown): void
}): HelpDocumentActions {
  const openExternalTarget = (
    target: keyof typeof HELP_EXTERNAL_URLS
  ): void => {
    void openExternal(HELP_EXTERNAL_URLS[target]).catch((error) => {
      reportError(`Open Help ${target} URL failed`, error)
    })
  }

  return {
    async openDocument(documentId, locale) {
      const rootPath = resolveHelpDocumentsRootPath({
        isPackaged,
        appPath,
        resourcesPath,
        locale
      })
      const result = await createHelpDocumentOpenResult({
        rootPath,
        documentId,
        workspaceLabel: translate(locale, 'help.workspaceLabel')
      })
      if (result) showDocument(result)
      else reportError(`Open bundled help document failed: ${documentId}`)
    },
    openWebsite: () => openExternalTarget('website'),
    openFeedback: () => openExternalTarget('feedback')
  }
}
