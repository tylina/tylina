import type { TylinaApi } from '../../../shared/document-intelligence'
import { createDocumentIntelligenceProviderApi } from '../document-intelligence/provider-api'

export function createAppHostServices(api: TylinaApi | undefined) {
  return {
    applicationUpdate: api?.applicationUpdate,
    documentIntelligence: createDocumentIntelligenceProviderApi(
      api?.documentIntelligence
    ),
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
    applicationMenu: api?.applicationMenu,
    applicationLifecycle: api?.applicationLifecycle,
    presenterApi: api?.presenter,
    contentImportApi: api?.contentImport,
    helpDocuments: api?.helpDocuments,
    editorCommands: api?.editorCommands
  }
}
