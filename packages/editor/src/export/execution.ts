import type { WorkspaceState } from '@tylina/document-intelligence'

import type {
  ExportApi,
  ExportDestination,
  TinymistExportResponse,
  WriteExportResultResponse
} from '@tylina/editor-host/export'
import { createWorkspaceProviderInput } from '../editor/state'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import {
  createTinymistExportCommand,
  createTinymistPreviewCommand,
  getExportExtension,
  isPagedFileExport,
  validateExportSettings,
  type ExportSettings
} from './model'

export type ExportPreview =
  | {
      kind: 'pages'
      pages: Array<{ pageNumber: number; imageData: string }>
    }
  | { kind: 'text'; text: string }

export async function executeExport({
  api,
  session,
  workspace,
  settings,
  destination,
  reveal,
  signal
}: {
  api: ExportApi
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  settings: ExportSettings
  destination: ExportDestination | null
  reveal: boolean
  signal?: AbortSignal
}): Promise<WriteExportResultResponse> {
  signal?.throwIfAborted()
  validateExportDelivery(api, settings)
  const validationErrors = validateExportSettings(settings)
  const firstError = Object.values(validationErrors)[0]
  if (firstError) {
    throw new Error(firstError)
  }

  const request = createTinymistExportCommand(settings)
  const exportWorkspace = await api.resolveWorkspace({
    workspace: createWorkspaceProviderInput(workspace)
  })
  signal?.throwIfAborted()
  const response = normalizeTinymistExportResponse(
    await session.exportDocument({
      signal,
      workspace: exportWorkspace,
      command: request.command,
      options: request.options
    })
  )
  signal?.throwIfAborted()

  return api.writeResult({
    workspaceRootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath,
    format: settings.format,
    extension: getExportExtension(settings),
    response,
    destination,
    pageNumberTemplate:
      isPagedFileExport(settings) && settings.pageNumberTemplate.trim()
        ? settings.pageNumberTemplate.trim()
        : undefined,
    reveal
  })
}

export function chooseExportDestination({
  api,
  workspace,
  settings
}: {
  api: ExportApi
  workspace: WorkspaceState
  settings: ExportSettings
}): Promise<ExportDestination | null> {
  return api.chooseDestination({
    workspaceRootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath,
    format: settings.format,
    extension: getExportExtension(settings),
    multiple: isPagedFileExport(settings)
  })
}

export async function executeExportPreview({
  api,
  session,
  workspace,
  settings
}: {
  api: ExportApi
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  settings: ExportSettings
}): Promise<ExportPreview> {
  validateExportDelivery(api, settings)
  const validationErrors = validateExportSettings(settings)
  const firstError = Object.values(validationErrors)[0]
  if (firstError) {
    throw new Error(firstError)
  }

  const request = createTinymistPreviewCommand(settings)
  const exportWorkspace = await api.resolveWorkspace({
    workspace: createWorkspaceProviderInput(workspace)
  })
  const response = normalizeTinymistExportResponse(
    await session.exportDocument({
      workspace: exportWorkspace,
      command: request.command,
      options: request.options
    })
  )

  if (request.previewKind === 'pages') {
    const pages = 'items' in response
      ? response.items.map((item) => ({
          pageNumber: item.page + 1,
          data: requireExportData(item.data)
        }))
      : [{ pageNumber: 1, data: requireExportData(response.data) }]
    return {
      kind: 'pages',
      pages: pages.map((page) => ({
        pageNumber: page.pageNumber,
        imageData: `data:${request.mimeType};base64,${page.data}`
      }))
    }
  }

  const data = 'items' in response
    ? requireExportData(response.items[0]?.data ?? null)
    : requireExportData(response.data)
  return {
    kind: 'text',
    text: decodeBase64Text(data)
  }
}

export function normalizeTinymistExportResponse(value: unknown): TinymistExportResponse {
  if (!isRecord(value)) {
    throw new Error('Tinymist returned no export result')
  }

  if (Array.isArray(value.items)) {
    const totalPages = asNonNegativeInteger(value.totalPages ?? value.total_pages)
    const items = value.items.map((item) => {
      if (!isRecord(item)) {
        throw new Error('Tinymist returned an invalid paged export result')
      }
      return {
        page: asNonNegativeInteger(item.page),
        path: asNullableString(item.path),
        data: asNullableString(item.data)
      }
    })
    if (items.length === 0) {
      throw new Error('Tinymist exported no pages')
    }
    return { totalPages, items }
  }

  return {
    path: asNullableString(value.path),
    data: asNullableString(value.data)
  }
}

function validateExportDelivery(api: ExportApi, settings: ExportSettings) {
  if (api.delivery === 'download' && settings.assetsPath.trim()) {
    throw new Error('External asset directories are not available for browser downloads.')
  }
}

function asNullableString(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value !== 'string') {
    throw new Error('Tinymist returned invalid export data')
  }
  return value
}

function requireExportData(value: string | null): string {
  if (!value) {
    throw new Error('Tinymist returned no preview data')
  }
  return value
}

function decodeBase64Text(value: string): string {
  const binary = globalThis.atob(value)
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

function asNonNegativeInteger(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error('Tinymist returned invalid page metadata')
  }
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
