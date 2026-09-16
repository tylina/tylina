import type { WorkspaceState } from '@tylina/document-intelligence'
import type { TinymistClient } from '@tylina/document-intelligence/protocol'
import type { TylinaMcpRendererResult, TylinaMcpExportFormat } from '@tylina/editor-host/tylina-mcp-control'
import type { TylinaMcpTemplateToolAppControl } from './template-tools'
import type { LoadTemplateCatalog, InspectTemplate } from './templates'
import type { ReadTylinaMcpSkillResource } from './skills'
import type { InspectPackage, LoadPackageCatalog } from './package-tools'

export interface TylinaMcpWorkspaceSnapshot {
  workspace: WorkspaceState | null
  mainFileRelativePath: string | null
  sourceFileCount: number
  resourceFileCount: number
  materializedResource?: {
    path: string
    bytes: Uint8Array<ArrayBuffer>
  }
}

export interface TylinaMcpSnapshotRequest {
  signal?: AbortSignal
  rootPath: string
  mainFilePath: string | null
  materializedSourceFilePath?: string | null
  materializedResourceFilePath?: string | null
}
export type TylinaMcpIntelligence = Pick<TinymistClient,
  'validateWorkspace' | 'evaluateExpression' | 'documentNodes' | 'renderPageSummary' |
  'renderPngOverview' | 'renderPngPage'>
export interface TylinaMcpToolAppControl extends TylinaMcpTemplateToolAppControl {
  getWorkspaceSnapshot?: import('@tylina/editor-host/workspace-inspection').WorkspaceInspectionHandler
  fileCommand?: import('@tylina/editor-host/workspace-file-commands').WorkspaceFileCommandHandler
  presenterControl?(command: import('@tylina/editor-host/presenter-control').PresenterControlRequest, signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'presenter-control' }>>
  getViewState?(signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'get-view-state' }>>
  setView?(change: import('@tylina/editor-host/view-control').TylinaViewChange, signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'set-view' }>>
  getEditorContext?(signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'get-editor-context' }>>
  getCurrentMainFile(signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'get-current-main-file' }>>
  setMainFile(request: { mainFile: string }, signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'set-main-file' }>>
  exportDocument(request: { mainFile: string; format: TylinaMcpExportFormat; destination: string;
    overwrite: boolean; ppi: number }, signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'export-document' }>>
  inspectPackage?: InspectPackage
}
export interface TylinaMcpToolServiceOptions {
  rootPath: string
  mainFilePath: string | null
  intelligence: TylinaMcpIntelligence
  loadSnapshot(request: TylinaMcpSnapshotRequest): Promise<TylinaMcpWorkspaceSnapshot>
  loadTemplateCatalog?: LoadTemplateCatalog
  loadPackageCatalog?: LoadPackageCatalog
  inspectPackage?: InspectPackage
  inspectTemplate?: InspectTemplate
  readSkillResource?: ReadTylinaMcpSkillResource
  appControl?: TylinaMcpToolAppControl
  pdfOcrRuntimeAssets?: import('@tylina/document-formats/ingestion').PdfOcrRuntimeAssets
  sourceDocumentIngestion?: import('./document-import-tools').SourceDocumentIngestion
  openImageRequest?: typeof fetch
  dispose?(): void
}
