import {
  detectSourceDocumentFormat,
  ingestSourceDocument,
  type IngestSourceDocumentRequest,
  type PdfOcrLanguage,
  type PdfOcrRuntimeAssets,
  type SourceIngestionReceipt,
  type SourceIngestionResult,
  type SourceIngestionWarning
} from '@tylina/document-formats/ingestion'
import {
  createWorkspacePathExtension,
  createWorkspacePathRelative
} from '@tylina/editor-host/workspace-path'
import { encodeBase64 } from '@tylina/editor-host/base64'
import { prepareWorkspaceImportResource } from '@tylina/editor-host/pasted-image'
import type { WorkspaceFileCommandHandler } from '@tylina/editor-host/workspace-file-commands'

import type {
  TylinaMcpSnapshotRequest,
  TylinaMcpWorkspaceSnapshot
} from './ports'
import {
  createTylinaMcpDisplayRelativePath,
  resolveTylinaMcpWorkspaceRelativePath
} from './workspace-paths'

const MAX_IMPORTED_MARKDOWN_CODE_UNITS = 384 * 1024
const MAX_IMPORT_WARNINGS = 100
const SHA256_PATTERN = /^[a-f0-9]{64}$/u

export type SourceDocumentIngestion = (
  request: IngestSourceDocumentRequest
) => Promise<SourceIngestionResult>

export interface TylinaMcpDocumentImportRequest {
  source: string
  expectedSourceSha256?: string
  destination: string
  expectedDestinationSha256: string | null
  allowIncomplete: boolean
  ocr?: {
    languages: PdfOcrLanguage[]
    maxPages?: number
    rasterPpi?: number
  }
}

export type TylinaMcpDocumentImportResult = {
  status: 'source-hash-required'
  source: string
  destination: string
  sourceFormat: NonNullable<ReturnType<typeof detectSourceDocumentFormat>>
  sourceBytes: number
  sourceSha256: string
} | {
  status: 'written' | 'ocr-required'
  source: string
  destination: string
  receipt: SourceIngestionReceipt
  warnings: SourceIngestionWarning[]
  warningCount: number
  warningsTruncated?: boolean
  write?: Record<string, unknown>
}

export function createTylinaMcpDocumentImportTool({
  rootPath,
  loadSnapshot,
  sha256,
  fileCommand,
  pdfOcrRuntimeAssets,
  ingest = ingestSourceDocument
}: {
  rootPath: string
  loadSnapshot(request: TylinaMcpSnapshotRequest): Promise<TylinaMcpWorkspaceSnapshot>
  sha256(value: string | Uint8Array<ArrayBuffer>): string | Promise<string>
  fileCommand?: WorkspaceFileCommandHandler
  pdfOcrRuntimeAssets?: PdfOcrRuntimeAssets
  ingest?: SourceDocumentIngestion
}) {
  return async (
    request: TylinaMcpDocumentImportRequest,
    signal?: AbortSignal
  ): Promise<TylinaMcpDocumentImportResult> => {
    signal?.throwIfAborted()
    if (request.expectedSourceSha256 !== undefined) {
      requireSha256(request.expectedSourceSha256, 'source')
    }
    if (request.expectedDestinationSha256 !== null) {
      requireSha256(request.expectedDestinationSha256, 'destination')
    }
    const sourceFormat = detectSourceDocumentFormat(request.source)
    if (!sourceFormat) {
      throw new Error('Document import supports workspace PDF, DOCX, PPTX, and XLSX files')
    }
    if (request.ocr && sourceFormat !== 'pdf') {
      throw new Error('OCR options are valid only for PDF source documents')
    }
    const sourcePath = resolveTylinaMcpWorkspaceRelativePath(
      rootPath,
      request.source
    )
    const destinationPath = resolveTylinaMcpWorkspaceRelativePath(
      rootPath,
      request.destination
    )
    if (createWorkspacePathExtension(destinationPath).toLowerCase() !== '.md') {
      throw new Error('The imported conservative source must use a .md destination')
    }
    const snapshot = await loadSnapshot({
      rootPath,
      mainFilePath: null,
      materializedResourceFilePath: sourcePath,
      signal
    })
    signal?.throwIfAborted()
    const resource = snapshot.materializedResource
    if (!resource || resource.path !== sourcePath) {
      throw new Error('The requested source document is not a workspace binary file')
    }
    const bytes = resource.bytes.slice()
    const sourceSha256 = await sha256(bytes)
    if (request.expectedSourceSha256 === undefined) {
      return {
        status: 'source-hash-required',
        source: request.source,
        destination: request.destination,
        sourceFormat,
        sourceBytes: bytes.byteLength,
        sourceSha256
      }
    }
    if (sourceSha256 !== request.expectedSourceSha256) {
      throw new Error('The source document changed. Read its current hash before importing it.')
    }
    if (!fileCommand) {
      throw new Error('Document import is unavailable because this host cannot publish workspace files')
    }
    if (request.ocr && !pdfOcrRuntimeAssets) {
      throw new Error('Local PDF OCR assets are unavailable in this host')
    }
    signal?.throwIfAborted()
    const result = await ingest({
      name: createTylinaMcpDisplayRelativePath(rootPath, sourcePath),
      bytes,
      signal,
      ...(request.ocr
        ? {
            ocr: {
              mode: 'missing-pages' as const,
              languages: request.ocr.languages,
              ...(request.ocr.maxPages === undefined
                ? {}
                : { maxPages: request.ocr.maxPages }),
              ...(request.ocr.rasterPpi === undefined
                ? {}
                : { rasterPpi: request.ocr.rasterPpi }),
              runtimeAssets: pdfOcrRuntimeAssets!
            }
          }
        : {})
    })
    signal?.throwIfAborted()
    if (
      result.receipt.sourceFormat !== sourceFormat ||
      result.receipt.sourceSha256 !== sourceSha256 ||
      result.receipt.sourceBytes !== bytes.byteLength ||
      result.receipt.textCharacters !== result.markdown.length
    ) {
      throw new Error('The document ingestion receipt does not match the captured source')
    }
    const warnings = result.warnings.slice(0, MAX_IMPORT_WARNINGS)
    const base = {
      source: request.source,
      destination: request.destination,
      receipt: result.receipt,
      warnings,
      warningCount: result.warnings.length,
      ...(result.warnings.length > warnings.length
        ? { warningsTruncated: true as const }
        : {})
    }
    if (result.receipt.requiresOcr && !request.allowIncomplete) {
      return { status: 'ocr-required', ...base }
    }
    if (result.markdown.length > MAX_IMPORTED_MARKDOWN_CODE_UNITS) {
      throw new Error(
        'Imported Markdown exceeds the 384 KiB Agent write budget; use Import Content in the editor'
      )
    }
    const prepared = prepareImportedResources({
      result,
      rootPath,
      destinationPath
    })
    if (prepared.markdown.length > MAX_IMPORTED_MARKDOWN_CODE_UNITS) {
      throw new Error(
        'Imported Markdown exceeds the 384 KiB Agent write budget after resource path allocation'
      )
    }
    const write = await fileCommand(prepared.resources.length > 0
      ? {
          kind: 'file-command',
          tool: 'tylina_write_import',
          args: {
            file: request.destination,
            contents: prepared.markdown,
            expectedSha256: request.expectedDestinationSha256,
            resources: prepared.resources
          }
        }
      : {
          kind: 'file-command',
          tool: 'tylina_write_file',
          args: {
            file: request.destination,
            contents: prepared.markdown,
            expectedSha256: request.expectedDestinationSha256
          }
        }, signal)
    return { status: 'written', ...base, write }
  }
}

function prepareImportedResources({
  result,
  rootPath,
  destinationPath
}: {
  result: SourceIngestionResult
  rootPath: string
  destinationPath: string
}): {
  markdown: string
  resources: Array<{
    file: string
    contentsBase64: string
    resourceKind: 'image' | 'data' | 'other'
  }>
} {
  let markdown = result.markdown
  const references = new Set<string>()
  const resources = result.resources.map((resource) => {
    const expectedReference = `tylina-import-resource://${resource.id}`
    if (resource.reference !== expectedReference || references.has(resource.reference)) {
      throw new Error('The source document returned an invalid resource reference')
    }
    references.add(resource.reference)
    const contentsBase64 = encodeBase64(resource.bytes)
    const prepared = prepareWorkspaceImportResource({
      rootPath,
      sourceFilePath: destinationPath,
      kind: resource.kind,
      contentsBase64,
      suggestedName: resource.suggestedName,
      mimeType: resource.mimeType
    })
    const file = createWorkspacePathRelative({
      rootPath,
      path: prepared.resource.path
    })
    if (!file) throw new Error('The imported resource path is outside the workspace')
    markdown = markdown.replaceAll(resource.reference, prepared.relativePath)
    return {
      file,
      contentsBase64,
      resourceKind: resource.kind
    }
  })
  if (markdown.includes('tylina-import-resource:')) {
    throw new Error('The source document contains an unresolved resource reference')
  }
  return { markdown, resources }
}

function requireSha256(value: string, owner: string): void {
  if (!SHA256_PATTERN.test(value)) {
    throw new Error(`The expected ${owner} SHA-256 is invalid`)
  }
}
