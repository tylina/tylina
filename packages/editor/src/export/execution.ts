import type {
  PresentationExportModel,
  WorkspaceState
} from '@tylina/document-intelligence'

import type {
  ExportApi,
  ExportDestination,
  TinymistExportResponse,
  WriteExportResultResponse
} from '@tylina/editor-host/export'
import { createOutputBaseName } from '@tylina/editor-host/export-filenames'
import { createWorkspaceProviderInput } from '../editor/state'
import { loadPresenterNotes } from '../presenter/notes'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import {
  createTinymistExportCommand,
  createTinymistPreviewCommand,
  getExportExtension,
  isPagedFileExport,
  selectedPageIndexes,
  validateExportSettings,
  type ExportSettings
} from './model'
import { normalizeTinymistExportResponse } from './tinymist-response'

export { normalizeTinymistExportResponse } from './tinymist-response'

export type ExportPreview =
  | {
      kind: 'pages'
      pages: Array<{ pageNumber: number; imageData: string }>
      presentation?: {
        mode: 'visual' | 'editable'
        editableTextCount: number
        fallbackTextCount: number
        warnings: string[]
      }
    }
  | { kind: 'text'; text: string }

export async function executeExport({
  api,
  session,
  workspace,
  settings,
  destination,
  reveal,
  signal,
  documentIntelligence
}: {
  api: ExportApi
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  settings: ExportSettings
  destination: ExportDestination | null
  reveal: boolean
  signal?: AbortSignal
  documentIntelligence?: PresentationModelCompiler
}): Promise<WriteExportResultResponse> {
  signal?.throwIfAborted()
  validateExportDelivery(api, settings)
  const validationErrors = validateExportSettings(settings)
  const firstError = Object.values(validationErrors)[0]
  if (firstError) {
    throw new Error(firstError)
  }

  if (isPresentationExport(settings)) {
    return executePresentationExport({
      api,
      session,
      workspace,
      settings,
      destination,
      reveal,
      signal,
      documentIntelligence
    })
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
  settings,
  documentIntelligence,
  signal
}: {
  api: ExportApi
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  settings: ExportSettings
  documentIntelligence?: PresentationModelCompiler
  signal?: AbortSignal
}): Promise<ExportPreview> {
  signal?.throwIfAborted()
  validateExportDelivery(api, settings)
  const validationErrors = validateExportSettings(settings)
  const firstError = Object.values(validationErrors)[0]
  if (firstError) {
    throw new Error(firstError)
  }

  if (isPresentationExport(settings)) {
    return executePresentationPreview({
      api,
      session,
      workspace,
      settings,
      documentIntelligence,
      signal
    })
  }

  const request = createTinymistPreviewCommand(settings)
  const exportWorkspace = await api.resolveWorkspace({
    workspace: createWorkspaceProviderInput(workspace)
  })
  const response = normalizeTinymistExportResponse(
    await session.exportDocument({
      workspace: exportWorkspace,
      command: request.command,
      options: request.options,
      signal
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

export interface PresentationModelCompiler {
  compilePresentationModel(request: {
    workspace: WorkspaceState
  }, signal?: AbortSignal): Promise<PresentationExportModel>
}

function isPresentationExport(settings: ExportSettings): boolean {
  return settings.format === 'pptx-visual' || settings.format === 'pptx-editable'
}

async function executePresentationExport({
  api,
  session,
  workspace,
  settings,
  destination,
  reveal,
  signal,
  documentIntelligence
}: {
  api: ExportApi
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  settings: ExportSettings
  destination: ExportDestination | null
  reveal: boolean
  signal?: AbortSignal
  documentIntelligence?: PresentationModelCompiler
}): Promise<WriteExportResultResponse> {
  signal?.throwIfAborted()
  const controller = new AbortController()
  const forwardAbort = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', forwardAbort, { once: true })
  if (signal?.aborted) forwardAbort()
  const activeSignal = controller.signal
  try {
    const exportWorkspace = await api.resolveWorkspace({
      workspace: createWorkspaceProviderInput(workspace)
    })
    activeSignal.throwIfAborted()
    const title = createOutputBaseName(workspace.mainFilePath)
    const presentation = import('@tylina/document-formats/presentation-worker')
    const notesByPageIndex = loadPresenterNotes({
      exportApi: undefined,
      languageServiceSession: session,
      workspace: exportWorkspace,
      signal: activeSignal
    })
    const artifact = settings.format === 'pptx-visual'
      ? await createVisualPresentation({
          session,
          workspace: exportWorkspace,
          settings,
          title,
          notesByPageIndex,
          signal: activeSignal,
          presentation
        })
      : await createEditablePresentation({
          compiler: requirePresentationCompiler(documentIntelligence),
          workspace,
          settings,
          title,
          notesByPageIndex,
          signal: activeSignal,
          presentation
        })
    activeSignal.throwIfAborted()
    return await api.writeResult({
      workspaceRootPath: workspace.rootPath,
      mainFilePath: workspace.mainFilePath,
      format: settings.format,
      extension: 'pptx',
      response: { path: null, data: null },
      dataBytes: artifact.bytes,
      destination,
      pageNumberTemplate: undefined,
      reveal
    })
  } catch (error) {
    controller.abort(error)
    throw error
  } finally {
    signal?.removeEventListener('abort', forwardAbort)
  }
}

async function createVisualPresentation({
  session,
  workspace,
  settings,
  title,
  notesByPageIndex,
  signal,
  presentation
}: {
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  settings: ExportSettings
  title: string
  notesByPageIndex: Promise<ReadonlyMap<number, string>>
  signal: AbortSignal
  presentation: Promise<typeof import('@tylina/document-formats/presentation-worker')>
}) {
  const responsePromise = session.exportDocument({
    workspace,
    command: 'tinymist.exportPng',
    options: createTinymistExportCommand(settings).options,
    signal
  })
  const [rawResponse, notes, writer] = await Promise.all([
    responsePromise,
    notesByPageIndex,
    presentation
  ])
  signal.throwIfAborted()
  const response = normalizeTinymistExportResponse(rawResponse)
  if (!('items' in response)) throw new Error('Tinymist returned a merged PNG instead of pages')
  const pages = response.items.map((item) => {
    const pngBase64 = requireExportData(item.data)
    const pixels = readPngDimensions(pngBase64)
    return {
      pageIndex: item.page,
      width: pixels.width * 72 / settings.ppi,
      height: pixels.height * 72 / settings.ppi,
      pngBase64
    }
  })
  return writer.createVisualPptxOffMainThread({ title, pages, notesByPageIndex: notes }, signal)
}

async function createEditablePresentation({
  compiler,
  workspace,
  settings,
  title,
  notesByPageIndex,
  signal,
  presentation
}: {
  compiler: PresentationModelCompiler
  workspace: WorkspaceState
  settings: ExportSettings
  title: string
  notesByPageIndex: Promise<ReadonlyMap<number, string>>
  signal: AbortSignal
  presentation: Promise<typeof import('@tylina/document-formats/presentation-worker')>
}) {
  signal.throwIfAborted()
  const [completeModel, notes, writer] = await Promise.all([
    compiler.compilePresentationModel({ workspace }, signal),
    notesByPageIndex,
    presentation
  ])
  signal.throwIfAborted()
  const model = selectPresentationPages(completeModel, settings.pages)
  return writer.createEditablePptxOffMainThread({ title, model, notesByPageIndex: notes }, signal)
}

async function executePresentationPreview({
  api,
  session,
  workspace,
  settings,
  documentIntelligence,
  signal
}: {
  api: ExportApi
  session: SourceEditorLanguageServiceSession
  workspace: WorkspaceState
  settings: ExportSettings
  documentIntelligence?: PresentationModelCompiler
  signal?: AbortSignal
}): Promise<ExportPreview> {
  signal?.throwIfAborted()
  const exportWorkspace = await api.resolveWorkspace({
    workspace: createWorkspaceProviderInput(workspace)
  })
  signal?.throwIfAborted()
  const request = createTinymistPreviewCommand(settings)
  const modelPromise = settings.format === 'pptx-editable'
    ? requirePresentationCompiler(documentIntelligence)
        .compilePresentationModel({ workspace }, signal)
    : null
  const responsePromise = session.exportDocument({
    workspace: exportWorkspace,
    command: request.command,
    options: request.options,
    signal
  })
  const [rawResponse, completeModel] = await Promise.all([responsePromise, modelPromise])
  signal?.throwIfAborted()
  const response = normalizeTinymistExportResponse(rawResponse)
  const pages = exportPreviewPages(response, request.mimeType ?? 'image/png')
  if (settings.format === 'pptx-visual') {
    return {
      kind: 'pages',
      pages,
      presentation: {
        mode: 'visual',
        editableTextCount: 0,
        fallbackTextCount: 0,
        warnings: []
      }
    }
  }
  if (!completeModel) throw new Error('Editable PPTX export requires the Typst compiler model')
  const model = selectPresentationPages(
    completeModel,
    settings.pages
  )
  return {
    kind: 'pages',
    pages,
    presentation: {
      mode: 'editable',
      editableTextCount: model.editableTextCount,
      fallbackTextCount: model.fallbackTextCount,
      warnings: model.warnings
    }
  }
}

function selectPresentationPages(
  model: PresentationExportModel,
  range: string
): PresentationExportModel {
  const selected = new Set(selectedPageIndexes(range, model.pages.length))
  const pages = model.pages.filter((page) => selected.has(page.pageIndex))
  const editableTextCount = pages.reduce((count, page) =>
    count + page.elements.filter((element) => element.kind === 'text').length, 0)
  const fallbackTextCount = pages.reduce((count, page) => count + page.fallbackTextCount, 0)
  const fonts = [...new Set(pages.flatMap((page) => page.elements
    .filter((element) => element.kind === 'text')
    .map((element) => element.fontFamily)))]
  return {
    pages,
    fonts,
    editableTextCount,
    fallbackTextCount,
    warnings: pages.length === model.pages.length
      ? model.warnings
      : fallbackTextCount > 0
        ? [`Selected pages keep ${fallbackTextCount} complex text run(s) in the vector background.`]
        : []
  }
}

function requirePresentationCompiler(
  compiler: PresentationModelCompiler | undefined
): PresentationModelCompiler {
  if (!compiler) throw new Error('Editable PPTX export requires the Typst compiler model')
  return compiler
}

function exportPreviewPages(
  response: TinymistExportResponse,
  mimeType: string
): Array<{ pageNumber: number; imageData: string }> {
  if (!('items' in response)) {
    return [{ pageNumber: 1, imageData: `data:${mimeType};base64,${requireExportData(response.data)}` }]
  }
  return response.items.map((item) => ({
    pageNumber: item.page + 1,
    imageData: `data:${mimeType};base64,${requireExportData(item.data)}`
  }))
}

function readPngDimensions(base64: string): { width: number; height: number } {
  const header = Uint8Array.from(atob(base64.slice(0, 40)), (character) => character.charCodeAt(0))
  if (
    header.length < 24 ||
    ![137, 80, 78, 71, 13, 10, 26, 10]
      .every((byte, index) => header[index] === byte)
  ) throw new Error('Tinymist returned invalid PNG page data')
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  if (width === 0 || height === 0) throw new Error('Tinymist returned empty PNG page data')
  return { width, height }
}

function validateExportDelivery(api: ExportApi, settings: ExportSettings) {
  if (api.delivery === 'download' && settings.assetsPath.trim()) {
    throw new Error('External asset directories are not available for browser downloads.')
  }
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
