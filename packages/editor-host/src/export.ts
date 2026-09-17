import type { WorkspaceState } from '@tylina/document-intelligence'

export const EXPORT_CHANNELS = {
  resolveWorkspace: 'tylina:export:resolve-workspace',
  chooseDestination: 'tylina:export:choose-destination',
  writeResult: 'tylina:export:write-result',
  quickPdf: 'tylina:export:quick-pdf',
  quickPptx: 'tylina:export:quick-pptx',
  updateQuickPptxAvailable: 'tylina:export:update-quick-pptx-available',
  showTool: 'tylina:export:show-tool'
} as const

export type ExportFormatId =
  | 'pdf'
  | 'png'
  | 'svg'
  | 'html'
  | 'markdown'
  | 'tex'
  | 'text'
  | 'query'
  | 'eval'
  | 'pptx-visual'
  | 'pptx-editable'

export interface TinymistSingleExportResponse {
  path: string | null
  data: string | null
}

export interface TinymistPagedExportItem {
  page: number
  path: string | null
  data: string | null
}

export interface TinymistPagedExportResponse {
  totalPages: number
  items: TinymistPagedExportItem[]
}

export type TinymistExportResponse =
  | TinymistSingleExportResponse
  | TinymistPagedExportResponse

export type ExportDestination =
  | { kind: 'file'; path: string }
  | { kind: 'directory'; path: string }

export interface ChooseExportDestinationRequest {
  workspaceRootPath: string
  mainFilePath: string
  format: ExportFormatId
  extension: string
  multiple: boolean
}

export interface WriteExportResultRequest {
  workspaceRootPath: string
  mainFilePath: string
  format: ExportFormatId
  extension?: string
  response: TinymistExportResponse
  /** Already-decoded bytes for a single generated artifact; avoids a main-thread base64 copy. */
  dataBytes?: Uint8Array<ArrayBuffer>
  destination: ExportDestination | null
  pageNumberTemplate?: string
  reveal: boolean
}

export interface WriteExportResultResponse {
  paths: string[]
}

export interface ExportApi {
  /** The Web host downloads files; native hosts support destination dialogs and reveal. */
  delivery?: 'download' | 'filesystem'
  resolveWorkspace(request: { workspace: WorkspaceState }): Promise<WorkspaceState>
  chooseDestination(
    request: ChooseExportDestinationRequest
  ): Promise<ExportDestination | null>
  writeResult(request: WriteExportResultRequest): Promise<WriteExportResultResponse>
  onQuickPdf(handler: () => void): () => void
  /** Hosts with a direct landscape-presentation action expose the shared editable export. */
  onQuickPptx?(handler: () => void): () => void
  /** Publishes eligibility derived from the editor's last successful rendered pages. */
  setQuickPptxAvailable?(available: boolean): void
  onShowTool(handler: () => void): () => void
}
