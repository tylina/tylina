import type { DocumentEvaluationValue, DocumentNodeKind } from '@tylina/document-intelligence'
import type { TylinaMcpExportFormat } from '@tylina/editor-host/tylina-mcp-control'
import type { TylinaMcpSkillResourceResult } from './skills'
import type { TylinaMcpTemplateToolMethods } from './template-tools'
import type { TylinaMcpPackageToolMethods } from './package-tools'
import type { TylinaMcpOpenImageToolMethods } from './open-image-tools'

export interface TylinaMcpWorkspaceInfo {
  root: string
  mainFile: string | null
  mainFileAvailable: boolean
  sourceFileCount: number
  resourceFileCount: number
  fileCountsScope: 'known'
  skillsRoot: string | null
  bundledSlideThemesRoot: string | null
}

export interface TylinaMcpSetMainFileResult {
  valid: true
  previousMainFile: string | null
  mainFile: string
}

export interface TylinaMcpExportDocumentResult {
  format: TylinaMcpExportFormat
  mainFile: string
  paths: string[]
}

export interface TylinaMcpToolRuntimeResult {
  workspaceRoot: string
  skillsRoot: string | null
  status: 'ready' | 'installing' | 'failed' | 'unavailable'
  uvExecutable?: string
  uvSource?: 'system' | 'managed'
  environment: Record<string, string>
  message?: string
  retryable?: boolean
}

export interface TylinaMcpValidationResult {
  valid: boolean
  mainFile: string | null
  error?: string
  diagnostics?: TylinaMcpDiagnostic[]
  diagnosticCount?: number
  diagnosticsTruncated?: boolean
}

export interface TylinaMcpDocumentEvaluation {
  valid: true
  mainFile: string
  mainFileSha256: string
  value: DocumentEvaluationValue
  warnings?: string[]
}

export type TylinaMcpDocumentEvaluationResult =
  | TylinaMcpDocumentEvaluation
  | TylinaMcpRenderPageFailure

export interface TylinaMcpDiagnostic {
  severity: 'error' | 'warning'
  message: string
  hints?: string[]
  location?: {
    file: string
    /** One-based source position for Agent-facing output. */
    start: { line: number; column: number }
    /** One-based source position for Agent-facing output. */
    end: { line: number; column: number }
  }
}

export interface TylinaMcpRenderSummary extends TylinaMcpValidationResult {
  pageCount?: number
  pages?: Array<{
    page: number
    width: number
    height: number
  }>
}

export interface TylinaMcpOutlineHeading {
  level: number
  title: string
  location: {
    file: string
    /** One-based source position for Agent-facing output. */
    start: { line: number; column: number }
    /** One-based source position for Agent-facing output. */
    end: { line: number; column: number }
  }
}

export interface TylinaMcpDocumentOutline {
  valid: true
  mainFile: string
  mainFileSha256: string
  scope: 'main-file'
  headingCount: number
  headings: TylinaMcpOutlineHeading[]
  headingsTruncated?: boolean
}

export type TylinaMcpDocumentOutlineResult =
  | TylinaMcpDocumentOutline
  | TylinaMcpRenderPageFailure

export interface TylinaMcpSemanticTarget {
  kind: DocumentNodeKind
  preview: string
  heading?: {
    level: number
    title: string
  }
  location: {
    file: string
    /** One-based source position for Agent-facing output. */
    start: { line: number; column: number }
    /** One-based source position for Agent-facing output. */
    end: { line: number; column: number }
  }
}

export interface TylinaMcpSemanticTargets {
  valid: true
  mainFile: string
  mainFileSha256: string
  sourceFile: string
  sourceFileSha256: string
  scope: 'source-file'
  targetCount: number
  targets: TylinaMcpSemanticTarget[]
  targetsTruncated?: boolean
}

export type TylinaMcpSemanticTargetsResult =
  | TylinaMcpSemanticTargets
  | TylinaMcpRenderPageFailure

export interface TylinaMcpRenderedPage {
  valid: true
  mainFile: string
  mainFileSha256: string
  page: number
  ppi: number
  pageSizePoints: {
    width: number
    height: number
  }
  imageSizePixels: {
    width: number
    height: number
  }
  mimeType: 'image/png'
  imageSha256: string
  pngBase64: string
}

export interface TylinaMcpRenderPageFailure extends TylinaMcpValidationResult {
  valid: false
  error: string
}

export type TylinaMcpRenderPageResult =
  | TylinaMcpRenderedPage
  | TylinaMcpRenderPageFailure

export interface TylinaMcpRenderedOverview {
  valid: true
  mainFile: string
  mainFileSha256: string
  totalPageCount: number
  startPage: number
  requestedPageCount: number
  returnedPageCount: number
  ppi: number
  nextStartPage?: number
  pages: Array<{
    page: number
    pageSizePoints: { width: number; height: number }
    imageSizePixels: { width: number; height: number }
    mimeType: 'image/png'
    imageSha256: string
    pngBase64: string
  }>
}

export type TylinaMcpRenderOverviewResult =
  | TylinaMcpRenderedOverview
  | TylinaMcpRenderPageFailure

export interface TylinaMcpToolService extends TylinaMcpTemplateToolMethods,
  TylinaMcpPackageToolMethods, TylinaMcpOpenImageToolMethods {
  fileCommand?: import('@tylina/editor-host/workspace-file-commands').WorkspaceFileCommandHandler
  presenterControl: import('@tylina/editor-host/presenter-control').PresenterControl
  viewState(signal?: AbortSignal): Promise<import('@tylina/editor-host/view-control').TylinaViewState>
  setView(change: import('@tylina/editor-host/view-control').TylinaViewChange, signal?: AbortSignal): Promise<import('@tylina/editor-host/view-control').TylinaViewState>
  workspaceInfo(signal?: AbortSignal): Promise<TylinaMcpWorkspaceInfo>
  editorContext(signal?: AbortSignal): Promise<import('@tylina/editor-host/editor-context').TylinaEditorContext>
  toolRuntime(request?: { retry?: boolean }, signal?: AbortSignal): Promise<TylinaMcpToolRuntimeResult>
  setMainFile(request: { file: string }, signal?: AbortSignal): Promise<TylinaMcpSetMainFileResult>
  exportDocument(request: {
    format: TylinaMcpExportFormat
    destination: string
    overwrite: boolean
    ppi: number
  }, signal?: AbortSignal): Promise<TylinaMcpExportDocumentResult>
  importDocument(
    request: import('./document-import-tools').TylinaMcpDocumentImportRequest,
    signal?: AbortSignal
  ): Promise<import('./document-import-tools').TylinaMcpDocumentImportResult>
  validateDocument(signal?: AbortSignal): Promise<TylinaMcpValidationResult>
  evaluateDocument(
    request: { expression: string },
    signal?: AbortSignal
  ): Promise<TylinaMcpDocumentEvaluationResult>
  documentOutline(signal?: AbortSignal): Promise<TylinaMcpDocumentOutlineResult>
  semanticTargets(request: {
    file?: string
    kinds?: DocumentNodeKind[]
  }, signal?: AbortSignal): Promise<TylinaMcpSemanticTargetsResult>
  readSkillResource(request: { path: string }): Promise<TylinaMcpSkillResourceResult>
  renderSummary(signal?: AbortSignal): Promise<TylinaMcpRenderSummary>
  renderOverview(request: {
    startPage: number
    pageCount: number
    ppi: number
  }, signal?: AbortSignal): Promise<TylinaMcpRenderOverviewResult>
  renderPage(request: { page: number; ppi: number }, signal?: AbortSignal): Promise<TylinaMcpRenderPageResult>
  dispose(): void
}
