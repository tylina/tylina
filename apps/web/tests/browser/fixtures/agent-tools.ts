import { createBrowserCompiler } from '../../../../../packages/wasm-runtime/src'
import { createTylinaMcpToolService } from '@tylina/agent-tools/tools'
import { createMemoryMcpWorkspaceSnapshot } from '@tylina/agent-tools/memory-snapshot'
import { sha256 } from '@tylina/agent-tools/crypto'
import { createPersistedDraftWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import { resolveTylinaMcpWorkspaceRelativePath } from '@tylina/agent-tools/workspace-paths'
import { decodeImageBase64 } from '@tylina/agent-tools/image-bytes'
import { createTylinaToolRegistry, TYLINA_MCP_TOOLS } from '@tylina/agent-tools/catalog'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { decodeBase64, encodeBase64 } from '@tylina/editor-host/base64'
import { createBundledPdfOcrRuntimeAssets } from '@tylina/document-formats/ingestion'
import { ingestSourceDocumentOffMainThread } from '@tylina/document-formats/ingestion-worker'

export async function verifyAgentTools() {
  const rootPath = createPersistedDraftWorkspaceRootPath(crypto.randomUUID())
  const path = (relative: string) => resolveTylinaMcpWorkspaceRelativePath(rootPath, relative)
  const source = '\ufeff#set page(width: 200pt, height: 200pt, margin: 10pt)\r\n= Main\r\n#include "章节 #%/part.typ"\r\n#pagebreak()\r\nSecond page'
  const workspace: PersistedWorkspaceRecord = { rootPath, rootAccess: 'memory', mainFilePath: path('main.typ'),
    activeSourceFilePath: path('main.typ'), resources: {}, files: {
      [path('main.typ')]: { path: path('main.typ'), contents: source },
      [path('章节 #%/part.typ')]: { path: path('章节 #%/part.typ'), contents: '== Included\n\n#figure(table(columns: 2, [A], [B]), caption: [Measured values])' }
    } }
  const compiler = createBrowserCompiler()
  const tools = createTylinaMcpToolService({ rootPath, mainFilePath: workspace.mainFilePath, intelligence: compiler, sha256,
    loadSnapshot: (request) => createMemoryMcpWorkspaceSnapshot(workspace, request), dispose: () => compiler.dispose() })
  const registry = createTylinaToolRegistry(tools)
  try {
    const info = await tools.workspaceInfo(), validation = await tools.validateDocument()
    if (!validation.valid) throw new Error(JSON.stringify(validation))
    const outline = await tools.documentOutline()
    const targets = await tools.semanticTargets({ file: '章节 #%/part.typ', kinds: ['heading', 'figure', 'table'] })
    const summary = await tools.renderSummary(), page = await tools.renderPage({ page: 1, ppi: 72 })
    const overview = await tools.renderOverview({ startPage: 1, pageCount: 2, ppi: 48 })
    const registeredPage = await registry.call(TYLINA_MCP_TOOLS.renderPage, { page: 1, ppi: 72 })
    if (registeredPage.content[1]?.type !== 'image') throw new Error('The portable tool registry lost the actual render image')
    if (!page.valid || !overview.valid || !outline.valid || !targets.valid) throw new Error('The actual WASM document tools failed')
    const bytes = decodeImageBase64(page.pngBase64)
    if (Array.from(bytes.subarray(0, 8)).join(',') !== '137,80,78,71,13,10,26,10') throw new Error('The provider did not return PNG bytes')
    if (page.imageSha256 !== await sha256(bytes) || page.mainFileSha256 !== await sha256(source)) throw new Error('Render provenance did not match actual bytes')
    for (const page of overview.pages) if (page.imageSha256 !== await sha256(decodeImageBase64(page.pngBase64))) throw new Error('Overview provenance did not match')
    workspace.files[path('main.typ')].contents = '= Latest\n'
    const latest = await tools.documentOutline()
    workspace.files[path('main.typ')].contents = '#unknown-function('
    const invalid = await tools.validateDocument()
    const outside = await tools.semanticTargets({ file: '../outside.typ' })
    return { toolNames: registry.definitions().map((tool) => tool.name), info, outline, targets, summary, page: { page: page.page, size: page.imageSizePixels, ppi: page.ppi },
      overview: { count: overview.returnedPageCount, total: overview.totalPageCount }, latest, invalid, outside }
  } finally { tools.dispose() }
}

export async function verifyAgentCancellation() {
  const rootPath = createPersistedDraftWorkspaceRootPath(crypto.randomUUID())
  const path = resolveTylinaMcpWorkspaceRelativePath(rootPath, 'main.typ')
  const workspace: PersistedWorkspaceRecord = { rootPath, rootAccess: 'memory', mainFilePath: path,
    activeSourceFilePath: path, resources: {}, files: { [path]: { path, contents: '= Warmup' } } }
  let cancellations = 0
  const compiler = createBrowserCompiler({ onCancel: () => { cancellations++ } })
  const tools = createTylinaMcpToolService({ rootPath, mainFilePath: path, intelligence: compiler, sha256,
    loadSnapshot: (request) => createMemoryMcpWorkspaceSnapshot(workspace, request), dispose: () => compiler.dispose() })
  const registry = createTylinaToolRegistry(tools)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    if (!(await tools.validateDocument()).valid) throw new Error('WASM warmup failed')
    workspace.files[path].contents = '#lorem(100000)'
    const controller = new AbortController()
    timer = setTimeout(() => controller.abort(), 100)
    let aborted = false
    try { await registry.call(TYLINA_MCP_TOOLS.validateDocument, {}, { signal: controller.signal }) }
    catch (error) { if (error instanceof Error && error.name === 'AbortError') aborted = true; else throw error }
    if (!aborted || cancellations !== 1) throw new Error('Agent cancellation did not terminate the active WASM engine')
    workspace.files[path].contents = '= Recovered after cancellation'
    const recovered = await tools.documentOutline()
    return { aborted, cancellations, recovered }
  } finally { clearTimeout(timer); tools.dispose() }
}

export async function verifyAgentDocumentImport() {
  const rootPath = createPersistedDraftWorkspaceRootPath(crypto.randomUUID())
  const path = (relative: string) => resolveTylinaMcpWorkspaceRelativePath(
    rootPath,
    relative
  )
  const source = createPdf('Evidence survives browser document import.')
  const workspace: PersistedWorkspaceRecord = {
    rootPath,
    rootAccess: 'memory',
    mainFilePath: null,
    activeSourceFilePath: null,
    files: {},
    resources: {
      [path('source.pdf')]: {
        path: path('source.pdf'),
        kind: 'other',
        contentsBase64: encodeBase64(source)
      }
    }
  }
  const compiler = createBrowserCompiler()
  const tools = createTylinaMcpToolService({
    rootPath,
    mainFilePath: null,
    intelligence: compiler,
    sha256,
    pdfOcrRuntimeAssets: createBundledPdfOcrRuntimeAssets(
      new URL('/', location.href)
    ),
    sourceDocumentIngestion: ingestSourceDocumentOffMainThread,
    loadSnapshot: (request) => createMemoryMcpWorkspaceSnapshot(
      workspace,
      request
    ),
    appControl: {
      async fileCommand(request) {
        if (request.tool !== 'tylina_write_file') {
          throw new Error('Unexpected file command')
        }
        const file = request.args.file
        const contents = request.args.contents
        if (typeof file !== 'string' || typeof contents !== 'string') {
          throw new Error('Invalid import write')
        }
        workspace.files[path(file)] = { path: path(file), contents }
        return { applied: true, saved: true, file }
      },
      async getCurrentMainFile() {
        return { kind: 'get-current-main-file', mainFile: null }
      },
      async setMainFile() {
        throw new Error('Unavailable')
      },
      async exportDocument() {
        throw new Error('Unavailable')
      }
    },
    dispose: () => compiler.dispose()
  })
  try {
    const registry = createTylinaToolRegistry(tools)
    const inspected = await registry.call(TYLINA_MCP_TOOLS.importDocument, {
      source: 'source.pdf',
      destination: 'source.md',
      expectedDestinationSha256: null
    })
    const inspectedContent = inspected.structuredContent as {
      status?: unknown
      sourceSha256?: unknown
    } | undefined
    if (inspectedContent?.status !== 'source-hash-required' ||
      typeof inspectedContent.sourceSha256 !== 'string') {
      throw new Error('Document import did not return source metadata')
    }
    const result = await registry.call(TYLINA_MCP_TOOLS.importDocument, {
      source: 'source.pdf',
      expectedSourceSha256: inspectedContent.sourceSha256,
      destination: 'source.md',
      expectedDestinationSha256: null
    })
    return {
      inspected: inspectedContent,
      receipt: result.structuredContent,
      markdown: workspace.files[path('source.md')]?.contents
    }
  } finally {
    tools.dispose()
  }
}

export async function verifyAgentOpenImageImport() {
  const rootPath = createPersistedDraftWorkspaceRootPath(crypto.randomUUID())
  const path = (relative: string) => resolveTylinaMcpWorkspaceRelativePath(
    rootPath,
    relative
  )
  const workspace: PersistedWorkspaceRecord = {
    rootPath,
    rootAccess: 'memory',
    mainFilePath: null,
    activeSourceFilePath: null,
    files: {},
    resources: {}
  }
  const compiler = createBrowserCompiler()
  const tools = createTylinaMcpToolService({
    rootPath,
    mainFilePath: null,
    intelligence: compiler,
    sha256,
    loadSnapshot: (request) => createMemoryMcpWorkspaceSnapshot(workspace, request),
    appControl: {
      async fileCommand(request) {
        if (request.tool !== 'tylina_write_resource') {
          throw new Error('Unexpected image file command')
        }
        const file = request.args.file
        const contentsBase64 = request.args.contentsBase64
        if (typeof file !== 'string' || typeof contentsBase64 !== 'string') {
          throw new Error('Invalid image resource write')
        }
        workspace.resources[path(file)] = {
          path: path(file),
          kind: 'image',
          contentsBase64
        }
        return { applied: true, saved: true, file }
      },
      async getCurrentMainFile() {
        return { kind: 'get-current-main-file', mainFile: null }
      },
      async setMainFile() { throw new Error('Unavailable') },
      async exportDocument() { throw new Error('Unavailable') }
    },
    dispose: () => compiler.dispose()
  })
  try {
    const registry = createTylinaToolRegistry(tools)
    const searched = await registry.call(TYLINA_MCP_TOOLS.searchImages, {
      query: 'scientific diagram',
      licensePolicy: 'public-domain',
      aspectRatio: 'wide',
      limit: 1
    })
    const search = searched.structuredContent as {
      available: boolean
      results?: Array<{ id: string; metadataSha256: string }>
    }
    const candidate = search.results?.[0]
    if (!search.available || !candidate) {
      throw new Error('Browser open-image search returned no candidate')
    }
    const imported = await registry.call(TYLINA_MCP_TOOLS.importImage, {
      id: candidate.id,
      expectedMetadataSha256: candidate.metadataSha256,
      licensePolicy: 'public-domain',
      destination: 'assets/diagram.png',
      expectedDestinationSha256: null
    })
    const resource = workspace.resources[path('assets/diagram.png')]
    if (!resource?.contentsBase64) throw new Error('Browser open-image import did not publish bytes')
    return {
      search,
      imported: imported.structuredContent,
      bytes: Array.from(decodeBase64(resource.contentsBase64))
    }
  } finally {
    tools.dispose()
  }
}

function createPdf(text: string): Uint8Array<ArrayBuffer> {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]
  let source = '%PDF-1.4\n'
  const offsets = [0]
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(new TextEncoder().encode(source).byteLength)
    source += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`
  }
  const xref = new TextEncoder().encode(source).byteLength
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  source += offsets.slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('')
  source += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`
  source += `startxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(source)
}
