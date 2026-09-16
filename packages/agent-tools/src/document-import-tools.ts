import {
  detectSourceDocumentFormat,
  ingestSourceDocument,
  MAX_SOURCE_INGESTION_RESOURCE_BYTES,
  MAX_SOURCE_INGESTION_RESOURCES,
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
import { prepareWorkspaceImportResourcePath } from '@tylina/editor-host/pasted-image'
import type { WorkspaceFileCommandHandler } from '@tylina/editor-host/workspace-file-commands'

import type {
  TylinaMcpSnapshotRequest,
  TylinaMcpWorkspaceSnapshot
} from './ports'
import {
  toTylinaMcpPublicationReceipt,
  type TylinaMcpPublicationReceipt
} from './file-command-gateway'
import {
  createTylinaMcpDisplayRelativePath,
  resolveTylinaMcpWorkspaceRelativePath
} from './workspace-paths'

const MAX_IMPORTED_MARKDOWN_CODE_UNITS = 384 * 1024
const MAX_IMPORT_WARNINGS = 100

export type SourceDocumentIngestion = (
  request: IngestSourceDocumentRequest
) => Promise<SourceIngestionResult>

export interface TylinaMcpDocumentImportRequest {
  source: string
  destination: string
  allowIncomplete: boolean
  ocr?: {
    languages: PdfOcrLanguage[]
    maxPages?: number
    rasterPpi?: number
  }
}

export type TylinaMcpDocumentImportResult = {
  status: 'written' | 'ocr-required'
  source: string
  destination: string
  receipt: SourceIngestionReceipt
  warnings: SourceIngestionWarning[]
  warningCount: number
  warningsTruncated?: boolean
  write?: TylinaMcpPublicationReceipt
}

export function createTylinaMcpDocumentImportTool({
  rootPath,
  loadSnapshot,
  fileCommand,
  pdfOcrRuntimeAssets,
  ingest = ingestSourceDocument
}: {
  rootPath: string
  loadSnapshot(request: TylinaMcpSnapshotRequest): Promise<TylinaMcpWorkspaceSnapshot>
  fileCommand?: WorkspaceFileCommandHandler
  pdfOcrRuntimeAssets?: PdfOcrRuntimeAssets
  ingest?: SourceDocumentIngestion
}) {
  return async (
    request: TylinaMcpDocumentImportRequest,
    signal?: AbortSignal
  ): Promise<TylinaMcpDocumentImportResult> => {
    signal?.throwIfAborted()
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
    const bytes = resource.bytes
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
      result.receipt.sourceName !== createTylinaMcpDisplayRelativePath(rootPath, sourcePath) ||
      result.receipt.sourceFormat !== sourceFormat ||
      result.receipt.sourceBytes !== bytes.byteLength ||
      result.receipt.textCharacters !== result.markdown.length ||
      result.receipt.resourceCount !== result.resources.length ||
      result.receipt.resourceBytes !== result.resources.reduce(
        (total, resource) => total + resource.bytes.byteLength,
        0
      )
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
            expectedSha256: null,
            resources: prepared.resources
          }
        }
      : {
          kind: 'file-command',
          tool: 'tylina_write_file',
          args: {
            file: request.destination,
            contents: prepared.markdown,
            expectedSha256: null
          }
        }, signal)
    return {
      status: 'written',
      ...base,
      write: toTylinaMcpPublicationReceipt(write)
    }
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
  if (result.resources.length > MAX_SOURCE_INGESTION_RESOURCES) {
    throw new Error('The source document returned too many resources')
  }
  let resourceBytes = 0
  const replacements: Array<{ reference: string; relativePath: string }> = []
  const resources = result.resources.map((resource) => {
    const expectedReference = `tylina-import-resource://${resource.id}`
    if (resource.reference !== expectedReference || references.has(resource.reference)) {
      throw new Error('The source document returned an invalid resource reference')
    }
    references.add(resource.reference)
    if (!markdown.includes(resource.reference)) {
      throw new Error('The source document returned an unreferenced resource')
    }
    if (!(resource.bytes instanceof Uint8Array) || resource.bytes.byteLength === 0) {
      throw new Error('The source document returned an empty or invalid resource')
    }
    resourceBytes += resource.bytes.byteLength
    if (resourceBytes > MAX_SOURCE_INGESTION_RESOURCE_BYTES) {
      throw new Error('The source document returned resources exceeding the 32 MB budget')
    }
    const prepared = prepareWorkspaceImportResourcePath({
      rootPath,
      sourceFilePath: destinationPath,
      kind: resource.kind,
      suggestedName: resource.suggestedName,
      mimeType: resource.mimeType
    })
    const file = createWorkspacePathRelative({
      rootPath,
      path: prepared.path
    })
    if (!file) throw new Error('The imported resource path is outside the workspace')
    replacements.push({
      reference: resource.reference,
      relativePath: prepared.relativePath
    })
    return {
      file,
      contentsBase64: encodeBase64(resource.bytes),
      resourceKind: resource.kind
    }
  })
  // Sequential resource ids share prefixes (`resource-1`, `resource-10`). Replace
  // longer opaque references first so one replacement cannot corrupt another.
  replacements.sort((left, right) => right.reference.length - left.reference.length)
  for (const replacement of replacements) {
    markdown = markdown.replaceAll(replacement.reference, replacement.relativePath)
  }
  if (markdown.includes('tylina-import-resource:')) {
    throw new Error('The source document contains an unresolved resource reference')
  }
  return { markdown, resources }
}
