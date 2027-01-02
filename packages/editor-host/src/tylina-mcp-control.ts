import { isReviewId, normalizeReviewedEditRequest, normalizeReviewedEditStatus, type ReviewedEditRequest, type ReviewedEditStatus } from './reviewed-edit-control'
import { normalizePresenterControlRequest, normalizePresenterControlState, type PresenterControlRequest, type PresenterControlState } from './presenter-control'
import { normalizeWorkspaceInspectionRequest, normalizeWorkspaceInspectionSnapshot, type WorkspaceInspectionRequest, type WorkspaceInspectionSnapshot } from './workspace-inspection'
import { normalizeWorkspaceFileCommand, type WorkspaceFileCommand } from './workspace-file-commands'
import {
  isCanonicalVirtualWorkspaceRelativePath
} from './virtual-workspace-path'
import { normalizeTylinaViewChange, normalizeTylinaViewState, type TylinaViewChange, type TylinaViewState } from './view-control'
import { normalizeEditorContext, type TylinaEditorContext } from './editor-context'

/** Document control remains available when the host owns its own Agent UI. */
export interface DocumentToolControlApi {
  onRequest(handler: (request: TylinaMcpRendererRequest, signal?: AbortSignal) => Promise<TylinaMcpRendererResult>): () => void
  /** IPC carries cancellation ids; AbortSignal objects cannot cross Electron's contextBridge. */
  onCancel?(handler: (requestId: string) => void): () => void
  onReviewSessionRevoked?(handler: (generation: string) => void): () => void
}

export const TYLINA_MCP_CONTROL_CHANNELS = {
  request: 'tylina:mcp-control:request',
  cancel: 'tylina:mcp-control:cancel',
  reviewSessionRevoked: 'tylina:mcp-control:review-session-revoked',
  response: 'tylina:mcp-control:response'
} as const

export const TYLINA_MCP_EXPORT_FORMATS = [
  'pdf',
  'png',
  'svg',
  'pptx-visual',
  'pptx-editable'
] as const
export type TylinaMcpExportFormat =
  (typeof TYLINA_MCP_EXPORT_FORMATS)[number]

export function isTylinaMcpSingleFileExportFormat(
  format: TylinaMcpExportFormat
): boolean {
  return format === 'pdf' || format === 'pptx-visual' || format === 'pptx-editable'
}

export function tylinaMcpExportExtension(format: TylinaMcpExportFormat): string {
  return format === 'pptx-visual' || format === 'pptx-editable' ? 'pptx' : format
}

interface TylinaMcpRendererRequestBase {
  requestId: string
  /** Renderer workspace identity, including virtual draft roots. */
  workspaceIdentityPath: string
}

interface TylinaMcpRendererMainRequestBase extends TylinaMcpRendererRequestBase {
  mainFileRelativePath: string
}

export type TylinaMcpRendererRequest =
  | (TylinaMcpRendererRequestBase & ReviewedEditRequest & { generation: string })
  | (TylinaMcpRendererRequestBase & WorkspaceInspectionRequest)
  | (TylinaMcpRendererRequestBase & WorkspaceFileCommand)
  | (TylinaMcpRendererRequestBase & { kind: 'presenter-control'; command: PresenterControlRequest })
  | (TylinaMcpRendererRequestBase & { kind: 'get-view-state' })
  | (TylinaMcpRendererRequestBase & { kind: 'set-view'; change: TylinaViewChange })
  | (TylinaMcpRendererRequestBase & { kind: 'get-editor-context' })
  | (TylinaMcpRendererRequestBase & {
      kind: 'get-current-main-file'
    })
  | (TylinaMcpRendererMainRequestBase & {
      kind: 'set-main-file'
    })
  | (TylinaMcpRendererMainRequestBase & {
      kind: 'export-document'
      /** In-process hosts can receive prepared bytes and own their atomic file write. */
      delivery?: 'bytes'
      format: TylinaMcpExportFormat
      destinationPath: string
      destinationRelativePath: string
      overwrite: boolean
      ppi: number
    })

export type TylinaMcpRendererResult =
  | { kind: 'request-edit-review'; proposalId: string }
  | { kind: 'get-edit-review'; status: ReviewedEditStatus | null }
  | { kind: 'presenter-control'; state: PresenterControlState }
  | { kind: 'get-workspace-snapshot'; snapshot: WorkspaceInspectionSnapshot }
  | { kind: 'file-command'; data: Record<string, unknown> }
  | { kind: 'get-view-state'; state: TylinaViewState }
  | { kind: 'set-view'; state: TylinaViewState }
  | { kind: 'get-editor-context'; context: TylinaEditorContext }
  | {
      kind: 'get-current-main-file'
      mainFile: string | null
    }
  | {
      kind: 'set-main-file'
      previousMainFile: string | null
      mainFile: string
    }
  | {
      kind: 'export-document'
      format: TylinaMcpExportFormat
      paths: string[]
      prepared?: import('./export').WriteExportResultRequest
    }

export interface TylinaMcpRendererResponse {
  requestId: string
  ok: boolean
  result?: TylinaMcpRendererResult
  error?: string
}

export function normalizeTylinaMcpRendererRequest(
  value: unknown
): TylinaMcpRendererRequest | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  const requestId = boundedString(candidate.requestId, 256)
  const workspaceIdentityPath = boundedString(candidate.workspaceIdentityPath, 8_192)
  if (!requestId || !workspaceIdentityPath) return null
  const base = { requestId, workspaceIdentityPath }
  if (candidate.kind === 'request-edit-review' || candidate.kind === 'get-edit-review') {
    const request = normalizeReviewedEditRequest(candidate)
    return request && isReviewId(candidate.generation) ? { ...base, ...request, generation: candidate.generation } : null
  }
  if (candidate.kind === 'get-workspace-snapshot') {
    const request = normalizeWorkspaceInspectionRequest(candidate)
    return request ? { ...base, ...request } : null
  }
  if (candidate.kind === 'file-command') {
    const command = normalizeWorkspaceFileCommand(candidate)
    return command ? { ...base, ...command } : null
  }
  if (candidate.kind === 'presenter-control') {
    const command = normalizePresenterControlRequest(candidate.command)
    return command ? { ...base, kind: 'presenter-control', command } : null
  }
  if (candidate.kind === 'get-view-state') return { ...base, kind: 'get-view-state' }
  if (candidate.kind === 'set-view') {
    const change = normalizeTylinaViewChange(candidate.change)
    return change ? { ...base, kind: 'set-view', change } : null
  }
  if (candidate.kind === 'get-editor-context') return { ...base, kind: 'get-editor-context' }
  if (candidate.kind === 'get-current-main-file') {
    return { ...base, kind: 'get-current-main-file' }
  }

  const mainFileRelativePath = candidate.mainFileRelativePath
  if (
    typeof mainFileRelativePath !== 'string' ||
    !isCanonicalVirtualWorkspaceRelativePath(mainFileRelativePath)
  ) {
    return null
  }
  const mainBase = { ...base, mainFileRelativePath }
  if (candidate.kind === 'set-main-file') {
    return { ...mainBase, kind: 'set-main-file' }
  }

  const destinationPath = boundedString(candidate.destinationPath, 8_192)
  const destinationRelativePath = candidate.destinationRelativePath
  if (
    candidate.kind !== 'export-document' ||
    !isExportFormat(candidate.format) ||
    !destinationPath ||
    typeof destinationRelativePath !== 'string' ||
    !isCanonicalVirtualWorkspaceRelativePath(destinationRelativePath) ||
    typeof candidate.overwrite !== 'boolean' ||
    !isExportPpi(candidate.ppi)
  ) {
    return null
  }
  return {
    ...mainBase,
    kind: 'export-document',
    format: candidate.format,
    destinationPath,
    destinationRelativePath,
    overwrite: candidate.overwrite,
    ppi: candidate.ppi
  }
}

export function normalizeTylinaMcpRendererResponse(
  value: unknown
): TylinaMcpRendererResponse | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  const requestId = boundedString(candidate.requestId, 256)
  if (!requestId || typeof candidate.ok !== 'boolean') return null
  if (!candidate.ok) {
    const error = boundedString(candidate.error, 8_192)
    return error ? { requestId, ok: false, error } : null
  }
  const result = normalizeRendererResult(candidate.result)
  return result ? { requestId, ok: true, result } : null
}

function normalizeRendererResult(value: unknown): TylinaMcpRendererResult | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (candidate.kind === 'request-edit-review') {
    return isReviewId(candidate.proposalId) ? { kind: candidate.kind, proposalId: candidate.proposalId } : null
  }
  if (candidate.kind === 'get-edit-review') {
    const status = normalizeReviewedEditStatus(candidate.status)
    return status || candidate.status === null ? { kind: candidate.kind, status } : null
  }
  if (candidate.kind === 'get-workspace-snapshot') {
    const snapshot = normalizeWorkspaceInspectionSnapshot(candidate.snapshot)
    return snapshot ? { kind: 'get-workspace-snapshot', snapshot } : null
  }
  if (candidate.kind === 'file-command') {
    return candidate.data && typeof candidate.data === 'object' && !Array.isArray(candidate.data)
      ? { kind: 'file-command', data: candidate.data as Record<string, unknown> } : null
  }
  if (candidate.kind === 'presenter-control') {
    const state = normalizePresenterControlState(candidate.state)
    return state ? { kind: 'presenter-control', state } : null
  }
  if (candidate.kind === 'get-view-state' || candidate.kind === 'set-view') {
    const state = normalizeTylinaViewState(candidate.state)
    return state ? { kind: candidate.kind, state } : null
  }
  if (candidate.kind === 'get-editor-context') {
    const context = normalizeEditorContext(candidate.context)
    return context ? { kind: 'get-editor-context', context } : null
  }
  if (candidate.kind === 'get-current-main-file') {
    const mainFile = canonicalRelativePathOrNull(candidate.mainFile)
    return mainFile === undefined
      ? null
      : { kind: 'get-current-main-file', mainFile }
  }
  if (candidate.kind === 'set-main-file') {
    const previousMainFile = canonicalRelativePathOrNull(candidate.previousMainFile)
    const mainFile = candidate.mainFile
    if (
      previousMainFile === undefined ||
      typeof mainFile !== 'string' ||
      !isCanonicalVirtualWorkspaceRelativePath(mainFile)
    ) {
      return null
    }
    return { kind: 'set-main-file', previousMainFile, mainFile }
  }
  if (
    candidate.kind !== 'export-document' ||
    !isExportFormat(candidate.format) ||
    !Array.isArray(candidate.paths) ||
    candidate.paths.length === 0 ||
    candidate.paths.length > 10_000 ||
    candidate.paths.some((path) =>
      typeof path !== 'string' ||
      !isCanonicalVirtualWorkspaceRelativePath(path)
    )
  ) {
    return null
  }
  return {
    kind: 'export-document',
    format: candidate.format,
    paths: [...candidate.paths] as string[]
  }
}

function canonicalRelativePathOrNull(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' && isCanonicalVirtualWorkspaceRelativePath(value)
    ? value
    : undefined
}

function isExportFormat(value: unknown): value is TylinaMcpExportFormat {
  return typeof value === 'string' &&
    TYLINA_MCP_EXPORT_FORMATS.some((format) => format === value)
}

function isExportPpi(value: unknown): value is number {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 36 &&
    value <= 288
}

function boundedString(value: unknown, maximumLength: number): string | null {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximumLength
    ? value
    : null
}

export { isReviewId, normalizeReviewedEditRequest, type ReviewedEditRequest } from './reviewed-edit-control'
