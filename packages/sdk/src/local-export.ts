import { posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { TinymistClient } from '@tylina/document-intelligence/protocol'
import type { TylinaMcpWorkspaceSnapshot } from '@tylina/agent-tools/ports'
import { createSourceEditorLanguageService } from '@tylina/node-runtime/language-service'
import {
  createNodeWorkspaceFileSystem,
  nativeWorkspacePath
} from '@tylina/node-runtime/workspace'
import type { LspProcessOptions } from '@tylina/node-runtime/lsp-transport'
import { createTinymistClientConfiguration } from '@tylina/editor-host/tinymist-client-config'
import { createOutputBaseName, createPageFileStem } from '@tylina/editor-host/export-filenames'
import { readPresenterNotesResponse } from '@tylina/editor-host/presenter-notes'
import { normalizeTinymistExportResponse } from '@tylina/editor-host/tinymist-export-response'
import {
  isTylinaMcpSingleFileExportFormat,
  tylinaMcpExportExtension
} from '@tylina/editor-host/tylina-mcp-control'
import { createVisualPresentationPage } from '@tylina/document-formats/presentation-pages'
import type { TylinaMcpToolAppControl } from '@tylina/agent-tools/ports'
import type { createNodeWorkspaceFileCommands } from '@tylina/node-runtime/workspace'

interface LocalExportOptions {
  root: string
  process: LspProcessOptions
  files: ReturnType<typeof createNodeWorkspaceFileCommands>
  intelligence: Pick<TinymistClient, 'compilePresentationModel'>
  loadSnapshot(request: {
    rootPath: string
    mainFilePath: string
    signal?: AbortSignal
  }): Promise<TylinaMcpWorkspaceSnapshot>
}

/** Export owns fresh compiler processes, with no stale memory overlays from earlier commands. */
export function createLocalExport({
  root,
  process,
  files,
  intelligence,
  loadSnapshot
}: LocalExportOptions): TylinaMcpToolAppControl['exportDocument'] {
  return async (request, signal) => {
    signal?.throwIfAborted()
    const file = nativeWorkspacePath(root, request.mainFile)
    const source = await files.read(request.mainFile, signal)
    if (source.text === null) throw new Error('The main document is not UTF-8 text')
    const language = createSourceEditorLanguageService(process)
    let output: StandardExportOutput | PresentationExportOutput
    try {
      await initializeLanguageService(language, root, file, source.text, signal)
      output = request.format === 'pptx-visual' || request.format === 'pptx-editable'
        ? await createPresentationOutput({
            request,
            root,
            file,
            language,
            intelligence,
            loadSnapshot,
            signal
          })
        : await createStandardOutput({ request, file, language, signal })
    } finally {
      language.dispose?.()
    }
    signal?.throwIfAborted()
    return publishExport({ root, request, output, files, signal })
  }
}

interface ExportRequest {
  mainFile: string
  format: Parameters<TylinaMcpToolAppControl['exportDocument']>[0]['format']
  destination: string
  overwrite: boolean
  ppi: number
}

interface StandardExportOutput {
  kind: 'standard'
  pages: Array<{ page: number; data: string }>
}

interface PresentationExportOutput {
  kind: 'presentation'
  bytes: Uint8Array<ArrayBuffer>
}

async function initializeLanguageService(
  language: ReturnType<typeof createSourceEditorLanguageService>,
  root: string,
  file: string,
  source: string,
  signal?: AbortSignal
): Promise<void> {
  await language.request('initialize', {
    processId: null,
    rootUri: pathToFileURL(root).href,
    capabilities: { workspace: { configuration: true } },
    initializationOptions: createTinymistClientConfiguration()
  }, signal)
  await language.notify('initialized', {})
  signal?.throwIfAborted()
  await language.notify('textDocument/didOpen', {
    textDocument: {
      uri: pathToFileURL(file).href,
      languageId: 'typst',
      version: 1,
      text: source
    }
  })
  await language.request('workspace/executeCommand', {
    command: 'tinymist.pinMain',
    arguments: [file]
  }, signal)
}

async function createStandardOutput({
  request,
  file,
  language,
  signal
}: {
  request: ExportRequest
  file: string
  language: ReturnType<typeof createSourceEditorLanguageService>
  signal?: AbortSignal
}): Promise<StandardExportOutput> {
  let command: string
  switch (request.format) {
    case 'pdf': command = 'tinymist.exportPdf'; break
    case 'png': command = 'tinymist.exportPng'; break
    case 'svg': command = 'tinymist.exportSvg'; break
    default: throw new Error(`Unsupported native export format: ${request.format}`)
  }
  const response = normalizeTinymistExportResponse(await executeExportCommand({
    language,
    file,
    command,
    options: request.format === 'png' ? { ppi: request.ppi } : {},
    signal
  }))
  const pages = 'items' in response
    ? response.items.map((page) => ({ page: page.page, data: requireExportData(page.data) }))
    : [{ page: 0, data: requireExportData(response.data) }]
  validateEncodedPages(pages)
  return { kind: 'standard', pages }
}

async function createPresentationOutput({
  request,
  root,
  file,
  language,
  intelligence,
  loadSnapshot,
  signal
}: {
  request: ExportRequest
  root: string
  file: string
  language: ReturnType<typeof createSourceEditorLanguageService>
  intelligence: LocalExportOptions['intelligence']
  loadSnapshot: LocalExportOptions['loadSnapshot']
  signal?: AbortSignal
}): Promise<PresentationExportOutput> {
  signal?.throwIfAborted()
  const writerPromise = import('@tylina/document-formats/presentation')
  const notesPromise = loadPresenterNotes(language, file, signal)
  if (request.format === 'pptx-visual') {
    const responsePromise = executeExportCommand({
      language,
      file,
      command: 'tinymist.exportPng',
      options: { fill: '#ffffff', ppi: request.ppi },
      signal
    })
    const [rawResponse, notesByPageIndex, writer] = await Promise.all([
      responsePromise,
      notesPromise,
      writerPromise
    ])
    const response = normalizeTinymistExportResponse(rawResponse)
    if (!('items' in response)) {
      throw new Error('Tinymist returned a merged PNG instead of presentation pages')
    }
    const pages = response.items.map((page) => createVisualPresentationPage({
      pageIndex: page.page,
      pngBase64: requireExportData(page.data),
      ppi: request.ppi
    }))
    const artifact = await writer.createVisualPptx({
      title: createOutputBaseName(request.mainFile),
      pages,
      notesByPageIndex
    })
    signal?.throwIfAborted()
    return { kind: 'presentation', bytes: artifact.bytes }
  }

  const snapshotPromise = loadSnapshot({
    rootPath: root,
    mainFilePath: file,
    signal
  })
  const [snapshot, notesByPageIndex, writer] = await Promise.all([
    snapshotPromise,
    notesPromise,
    writerPromise
  ])
  if (!snapshot.workspace) throw new Error('The main Typst workspace is unavailable')
  const model = await intelligence.compilePresentationModel({
    workspace: snapshot.workspace
  }, signal)
  signal?.throwIfAborted()
  const artifact = await writer.createEditablePptx({
    title: createOutputBaseName(request.mainFile),
    model,
    notesByPageIndex
  })
  signal?.throwIfAborted()
  return { kind: 'presentation', bytes: artifact.bytes }
}

async function loadPresenterNotes(
  language: ReturnType<typeof createSourceEditorLanguageService>,
  file: string,
  signal?: AbortSignal
): Promise<Map<number, string>> {
  const response = await executeExportCommand({
    language,
    file,
    command: 'tinymist.exportQuery',
    options: {
      format: 'json',
      outputExtension: 'pdfpc',
      selector: '<pdfpc-file>',
      one: false,
      pretty: false
    },
    signal
  })
  return readPresenterNotesResponse(response)
}

function executeExportCommand({
  language,
  file,
  command,
  options,
  signal
}: {
  language: ReturnType<typeof createSourceEditorLanguageService>
  file: string
  command: string
  options: Record<string, unknown>
  signal?: AbortSignal
}): Promise<unknown> {
  return language.request('workspace/executeCommand', {
    command,
    arguments: [file, options, { write: false, open: false }]
  }, signal)
}

async function publishExport({
  root,
  request,
  output,
  files,
  signal
}: {
  root: string
  request: ExportRequest
  output: StandardExportOutput | PresentationExportOutput
  files: LocalExportOptions['files']
  signal?: AbortSignal
}): Promise<Awaited<ReturnType<TylinaMcpToolAppControl['exportDocument']>>> {
  const singleFile = isTylinaMcpSingleFileExportFormat(request.format)
  const extension = tylinaMcpExportExtension(request.format)
  if (singleFile && posix.extname(request.destination).toLocaleLowerCase() !== `.${extension}`) {
    throw new Error(`Use a .${extension} destination for ${extension.toUpperCase()} export`)
  }
  const encodedPages = output.kind === 'standard' ? output.pages : []
  if (singleFile && output.kind === 'standard' && encodedPages.length !== 1) {
    throw new Error('A single-file export returned an invalid page count')
  }
  const fs = createNodeWorkspaceFileSystem(root)
  const entries = output.kind === 'presentation'
    ? [{ file: request.destination, bytes: output.bytes }]
    : encodedPages.map((page) => ({
        file: singleFile
          ? request.destination
          : posix.join(
              request.destination,
              `${createPageFileStem({
                outputBaseName: createOutputBaseName(request.mainFile),
                page: page.page + 1,
                totalPages: encodedPages.length
              })}.${extension}`
            ),
        bytes: Uint8Array.from(Buffer.from(page.data, 'base64'))
      }))
  const changes = []
  for (const entry of entries) {
    if (posix.extname(entry.file).toLocaleLowerCase() !== `.${extension}`) {
      throw new Error('Use a destination with the export format extension')
    }
    const existing = await fs.stat(entry.file, signal)
    if (existing && !request.overwrite) {
      throw new Error(
        'Export destination already exists; choose another path or explicitly allow overwrite'
      )
    }
    const previous = existing ? await files.read(entry.file, signal) : null
    changes.push({
      file: entry.file,
      bytes: entry.bytes,
      expectedVersion: previous?.version ?? null
    })
  }
  await files.apply(changes, signal)
  return {
    kind: 'export-document',
    format: request.format,
    paths: changes.map(({ file }) => file)
  }
}

function validateEncodedPages(pages: readonly { data: string }[]): void {
  if (!pages.length || pages.length > 4_096) {
    throw new Error('An export transaction supports at most 4096 page files')
  }
  const encodedLimit = 4 * Math.ceil(64 * 1024 * 1024 / 3)
  let encodedBytes = 0
  for (const page of pages) {
    encodedBytes += page.data.length
    if (page.data.length > encodedLimit || encodedBytes > encodedLimit * 2) {
      throw new Error('The export exceeds its memory budget')
    }
  }
}

function requireExportData(value: string | null): string {
  if (!value) throw new Error('Tinymist did not return export bytes')
  return value
}
