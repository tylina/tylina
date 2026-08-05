import type { PersistedWorkspaceOpenResult } from '../../shared/workspace-persistence'
import type { AppLocale } from '../../shared/locale'
import { translate } from '../../shared/locale'
import {
  HELP_EXTERNAL_URLS,
  type HelpDocumentId
} from '../../shared/help-documents'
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
