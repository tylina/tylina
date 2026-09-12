import type { EditorHost } from '@tylina/editor-host'
import { createDocumentIntelligenceProviderApi } from '../document-intelligence/provider-api'

export function createAppHostServices(api: EditorHost | undefined) {
  return {
    applicationUpdate: api?.applicationUpdate,
    documentIntelligence: createDocumentIntelligenceProviderApi(
      api?.documentIntelligence
    ),
    sourceNavigation: api?.sourceNavigation,
    sourceEditorLanguageService: api?.sourceEditorLanguageService,
    editorSettings: api?.editorSettings,
    workspacePersistence: api?.workspacePersistence,
    workspaceHistory: api?.workspaceHistory,
    templateGallery: api?.templateGallery,
    exportApi: api?.export,
    symbolPalette: api?.symbolPalette,
    editorTools: api?.editorTools,
    workspaceTerminal: api?.workspaceTerminal,
    workspaceAgent: api?.workspaceAgent,
    documentToolControl: api?.documentToolControl,
    applicationMenu: api?.applicationMenu,
    applicationLifecycle: api?.applicationLifecycle,
    presenterApi: api?.presenter,
    contentImportApi: api?.contentImport,
    helpDocuments: api?.helpDocuments,
    editorCommands: api?.editorCommands
  }
}
