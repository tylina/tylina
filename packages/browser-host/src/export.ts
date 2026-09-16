import type { ExportApi, ExportFormatId, WriteExportResultRequest } from '@tylina/editor-host/export'
import { createOutputBaseName, createPageFileStem, normalizeExportExtension } from '@tylina/editor-host/export-filenames'
import type { BrowserWorkspaceSurface } from './workspace/surface'
import { decodeBase64, FILE_SIZE_LIMIT, WORKSPACE_SIZE_LIMIT } from './workspace/bytes'
import { packFiles } from './workspace/archive'
import { createEvent } from './events'

const mimeTypes: Record<ExportFormatId, string> = {
  pdf: 'application/pdf', svg: 'image/svg+xml', png: 'image/png', html: 'text/html',
  markdown: 'text/markdown', tex: 'application/x-tex', text: 'text/plain', query: 'application/json',
  eval: 'application/json',
  'pptx-visual': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'pptx-editable': 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
}

/** Validate the complete result before publishing a download. Source is never rewritten. */
export function createExportDownloads(request: WriteExportResultRequest) {
  const base = createOutputBaseName(request.mainFilePath)
  const extension = normalizeExportExtension(request.extension ?? request.format)
  const files: Record<string, Uint8Array<ArrayBuffer>> = Object.create(null)
  let size = 0
  const addBytes = (name: string, bytes: Uint8Array<ArrayBuffer>) => {
    if (Object.hasOwn(files, name)) throw new Error('Page filenames must be unique. Include {p} in the filename template.')
    size += bytes.byteLength
    if (bytes.byteLength > FILE_SIZE_LIMIT || size > WORKSPACE_SIZE_LIMIT) throw new Error('The export exceeds 128 MB')
    files[name] = bytes
  }
  const add = (name: string, data: string | null) => {
    if (data === null) throw new Error('Tinymist returned no export data')
    if (data.length > Math.ceil(FILE_SIZE_LIMIT / 3) * 4) throw new Error('An exported file exceeds 64 MB')
    addBytes(name, decodeBase64(data))
  }
  if ('items' in request.response) {
    if (request.dataBytes) throw new Error('Decoded export bytes can only describe one file')
    if (!request.response.items.length || request.response.items.length > 4096) throw new Error('Invalid exported page count')
    for (const item of request.response.items) {
      const stem = createPageFileStem({ template: request.pageNumberTemplate, outputBaseName: base,
        page: item.page + 1, totalPages: request.response.totalPages })
      add(`${stem}.${extension}`, item.data)
    }
  } else if (request.dataBytes) {
    if (request.response.data !== null) throw new Error('Export data must have one byte representation')
    addBytes(`${base}.${extension}`, request.dataBytes)
  } else add(`${base}.${extension}`, request.response.data)
  return { files, archiveName: `${base}-${extension}.zip`,
    mimeType: (request.format === 'query' || request.format === 'eval') && extension === 'yaml'
      ? 'application/yaml'
      : mimeTypes[request.format] }
}

export function createBrowserExports(surface: BrowserWorkspaceSurface) {
  const quickPdf = createEvent()
  const quickPptx = createEvent()
  const show = createEvent()
  const change = createEvent()
  let quickPptxAvailable = false
  const lifetime = new AbortController()
  const api: ExportApi = {
    delivery: 'download',
    async resolveWorkspace({ workspace }) { return workspace },
    async chooseDestination() { return null },
    async writeResult(request) {
      lifetime.signal.throwIfAborted()
      const { files, archiveName, mimeType } = createExportDownloads(request)
      const paths = Object.keys(files)
      if (paths.length === 1) surface.download(paths[0], files[paths[0]], mimeType)
      else {
        const archive = await packFiles(files, lifetime.signal)
        lifetime.signal.throwIfAborted()
        surface.download(archiveName, archive, 'application/zip')
      }
      return { paths }
    },
    onQuickPdf: quickPdf.subscribe,
    onQuickPptx: quickPptx.subscribe,
    setQuickPptxAvailable(available) {
      if (quickPptxAvailable === available) return
      quickPptxAvailable = available
      change.emit()
    },
    onShowTool: show.subscribe
  }
  return {
    api,
    quickPdf: quickPdf.emit,
    quickPptx: quickPptx.emit,
    show: show.emit,
    isQuickPptxAvailable: () => quickPptxAvailable,
    subscribe: change.subscribe,
    dispose() {
      lifetime.abort()
      quickPdf.clear()
      quickPptx.clear()
      show.clear()
      change.clear()
    }
  }
}
