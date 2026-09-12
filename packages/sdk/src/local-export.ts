import { posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createSourceEditorLanguageService } from '@tylina/node-runtime/language-service'
import { createNodeWorkspaceFileSystem, nativeWorkspacePath } from '@tylina/node-runtime/workspace'
import type { LspProcessOptions } from '@tylina/node-runtime/lsp-transport'
import { createTinymistClientConfiguration } from '@tylina/editor-host/tinymist-client-config'
import { createOutputBaseName, createPageFileStem } from '@tylina/editor-host/export-filenames'
import type { TinymistExportResponse } from '@tylina/editor-host/export'
import type { TylinaMcpToolAppControl } from '@tylina/agent-tools/ports'
import type { createNodeWorkspaceFileCommands } from '@tylina/node-runtime/workspace'

/** Export owns a fresh language service, with no stale memory overlays from earlier commands. */
export function createLocalExport(root: string, process: LspProcessOptions, files: ReturnType<typeof createNodeWorkspaceFileCommands>) {
  const exportDocument: TylinaMcpToolAppControl['exportDocument'] = async (request, signal) => {
    signal?.throwIfAborted()
    const file = nativeWorkspacePath(root, request.mainFile)
    const source = await files.read(request.mainFile, signal)
    if (source.text === null) throw new Error('The main document is not UTF-8 text')
    const language = createSourceEditorLanguageService(process)
    let response: TinymistExportResponse
    try {
      await language.request('initialize', { processId: null, rootUri: pathToFileURL(root).href,
        capabilities: { workspace: { configuration: true } }, initializationOptions: createTinymistClientConfiguration() }, signal)
      await language.notify('initialized', {})
      signal?.throwIfAborted()
      await language.notify('textDocument/didOpen', { textDocument: {
        uri: pathToFileURL(file).href, languageId: 'typst', version: 1, text: source.text
      } })
      await language.request('workspace/executeCommand', { command: 'tinymist.pinMain', arguments: [file] }, signal)
      response = await language.request('workspace/executeCommand', {
        command: { pdf: 'tinymist.exportPdf', png: 'tinymist.exportPng', svg: 'tinymist.exportSvg' }[request.format],
        arguments: [file, request.format === 'png' ? { ppi: request.ppi } : {}, { write: false, open: false }]
      }, signal) as TinymistExportResponse
    } finally { language.dispose?.() }
    signal?.throwIfAborted()
    const pages = 'items' in response ? response.items : [{ page: 1, data: response.data }]
    if (!pages.length || pages.length > 4096) throw new Error('An export transaction supports at most 4096 page files')
    // Bound decoded output before allocating every page buffer. Publication has its own old/new byte budget.
    const encodedLimit = 4 * Math.ceil(64 * 1024 * 1024 / 3)
    let encodedBytes = 0
    for (const page of pages) {
      if (typeof page.data !== 'string' || !page.data.length) throw new Error('Tinymist did not return export bytes')
      encodedBytes += page.data.length
      if (page.data.length > encodedLimit || encodedBytes > encodedLimit * 2) throw new Error('The export exceeds its memory budget')
    }
    const fs = createNodeWorkspaceFileSystem(root)
    const changes = []
    for (const page of pages) {
      const output = request.format === 'pdf' ? request.destination : posix.join(request.destination,
        `${createPageFileStem({ outputBaseName: createOutputBaseName(request.mainFile), page: page.page, totalPages: pages.length })}.${request.format}`)
      // Export cannot replace a source document, even with overwrite enabled.
      if (posix.extname(output).toLowerCase() !== `.${request.format}`) throw new Error('Use a destination with the export format extension')
      const existing = await fs.stat(output, signal)
      if (existing && !request.overwrite) throw new Error('Export destination already exists; choose another path or explicitly allow overwrite')
      const previous = existing ? await files.read(output, signal) : null
      changes.push({ file: output, bytes: Uint8Array.from(Buffer.from(page.data!, 'base64')), expectedSha256: previous?.sha256 ?? null })
    }
    await files.apply(changes, signal)
    return { kind: 'export-document', format: request.format, paths: changes.map(({ file }) => file) }
  }
  return exportDocument
}
