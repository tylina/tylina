import { createBrowserLanguageService } from '../../../../../packages/wasm-runtime/src/language-service'
import { createSourceEditorLanguageServiceInitializeParams } from '../../../../../packages/editor/src/source-editor/language-service/ipc-transport'
import { createSourceEditorLanguageServiceWorkspace } from '../../../../../packages/editor/src/source-editor/language-service/bridge'
import { createWorkspaceFileUri } from '@tylina/editor-host/workspace-path'
import { normalizeTinymistExportResponse } from '../../../../../packages/editor/src/export/execution'

/** Exercise the real WASM exporter on virtual paths, with no native filesystem. */
export async function verifyExports() {
  const api = createBrowserLanguageService()
  const root = '/workspaces/export 中文'
  const main = `${root}/main #%.typ`
  const uri = createWorkspaceFileUri(main)
  const source = '#set page(width: 80mm, height: 40mm)\n#metadata((message: "真实备注")) <notes>\n= First\n#pagebreak()\n= Second'
  const request = (method: string, params: unknown) => api.request({ method, params }) as Promise<any>
  const exportDocument = (command: string, options: object = {}, write = false) => request('workspace/executeCommand', {
    command: `tinymist.export${command}`, arguments: [main, options, { write, open: false }]
  }).then(normalizeTinymistExportResponse) as Promise<any>
  const text = (data: string) => new TextDecoder().decode(Uint8Array.from(atob(data), (char) => char.charCodeAt(0)))
  try {
    await request('initialize', createSourceEditorLanguageServiceInitializeParams(createSourceEditorLanguageServiceWorkspace({
      rootPath: root, mainFilePath: main, rootAccess: 'memory', files: {}, resources: {}, sourceRevision: 1, renderGeneration: 1
    })))
    await api.notify({ method: 'initialized', params: {} })
    await api.notify({ method: 'textDocument/didOpen', params: { textDocument: { uri, text: source, languageId: 'typst', version: 1 } } })
    await request('workspace/executeCommand', { command: 'tinymist.pinMain', arguments: [main] })
    const query = await exportDocument('Query', { format: 'json', selector: '<notes>', field: 'value', one: true })
    const pdf = await exportDocument('Pdf')
    const svg = await exportDocument('Svg')
    const png = await exportDocument('Png', { ppi: 72, pages: ['2'] })
    let writeError = ''
    try { await exportDocument('Pdf', {}, true) } catch (error) { writeError = String(error) }
    const recovered = await exportDocument('Query', { format: 'json', selector: '<notes>', field: 'value', one: true })
    return {
      query: JSON.parse(text(query.data)), queryPath: query.path,
      pdf: atob(pdf.data).slice(0, 5), pdfPath: pdf.path,
      svg: svg.items.map((item: any) => ({ page: item.page, path: item.path, valid: text(item.data).includes('<svg') })),
      svgPages: svg.totalPages,
      png: png.items.map((item: any) => ({ page: item.page, path: item.path, signature: [...atob(item.data).slice(0, 8)].map((c) => c.charCodeAt(0)) })),
      pngPages: png.totalPages, writeError, recovered: JSON.parse(text(recovered.data))
    }
  } finally { api.dispose() }
}
