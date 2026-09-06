import type { TranslationKey } from './locale'
import type { AppLocale } from './locale'
import type { PersistedWorkspaceOpenResult } from './workspace-persistence'

export const HELP_DOCUMENT_CHANNELS = {
  open: 'tylina:help-documents:open'
} as const

export const HELP_GUIDE_DOCUMENTS = [
  {
    id: 'whats-new',
    fileName: '00-whats-new.typ',
    menuLabelKey: 'help.whatsNew'
  },
  {
    id: 'quick-start',
    fileName: '01-quick-start.typ',
    menuLabelKey: 'help.quickStart'
  },
  {
    id: 'typst-reference',
    fileName: '02-typst-reference.typ',
    menuLabelKey: 'help.typstReference'
  },
  {
    id: 'workspaces-and-files',
    fileName: '03-workspaces-and-files.typ',
    menuLabelKey: 'help.workspacesAndFiles'
  },
  {
    id: 'images-and-resources',
    fileName: '04-images-and-resources.typ',
    menuLabelKey: 'help.imagesAndResources'
  },
  {
    id: 'visual-tools',
    fileName: '05-visual-tools.typ',
    menuLabelKey: 'help.visualTools'
  },
  {
    id: 'more-topics',
    fileName: '06-more-topics.typ',
    menuLabelKey: 'help.moreTopics'
  }
] as const satisfies readonly {
  id: string
  fileName: string
  menuLabelKey: TranslationKey
}[]

export const HELP_PRODUCT_DOCUMENTS = [
  {
    id: 'credits',
    fileName: '07-credits.typ',
    menuLabelKey: 'help.credits'
  },
  {
    id: 'change-log',
    fileName: '08-change-log.typ',
    menuLabelKey: 'help.changeLog'
  },
  {
    id: 'privacy-policy',
    fileName: '09-privacy-policy.typ',
    menuLabelKey: 'help.privacyPolicy'
  }
] as const satisfies readonly {
  id: string
  fileName: string
  menuLabelKey: TranslationKey
}[]

export const HELP_DOCUMENTS = [
  ...HELP_GUIDE_DOCUMENTS,
  ...HELP_PRODUCT_DOCUMENTS
] as const

export const HELP_EXTERNAL_URLS = {
  website: 'https://tylina.github.io/',
  feedback: 'https://github.com/tylina/tylina-issues',
  acpSetup: 'https://tylina.github.io/docs/acp/'
} as const

export type HelpDocumentId = (typeof HELP_DOCUMENTS)[number]['id']

/** Build-owned, immutable language bundle; file contents stay in the lazy asset. */
export interface HelpDocumentAsset {
  locale: AppLocale
  asset: string
  sha256: string
  bytes: number
}

export interface HelpDocumentsApi {
  onOpen(handler: (result: PersistedWorkspaceOpenResult) => void): () => void
}

export function findHelpDocument(id: HelpDocumentId) {
  return HELP_DOCUMENTS.find((document) => document.id === id)
}
