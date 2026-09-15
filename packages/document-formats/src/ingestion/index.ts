export type SourceDocumentFormat = 'pdf' | 'docx' | 'pptx' | 'xlsx'

export interface SourceIngestionWarning {
  code: string
  message: string
  page?: number
  part?: string
  count?: number
  limit?: number
  label?: string
  confidence?: number
  provider?: string
}

export interface SourceIngestionReceipt {
  sourceName: string
  sourceFormat: SourceDocumentFormat
  sourceBytes: number
  sourceSha256: string
  pageCount?: number
  slideCount?: number
  sheetCount?: number
  textCharacters: number
  resourceCount: number
  resourceBytes: number
  requiresOcr: boolean
  ocr?: import('./pdf-ocr').PdfOcrReceipt
}

export interface SourceIngestionResult {
  markdown: string
  resources: import('./resources').SourceIngestionResource[]
  warnings: SourceIngestionWarning[]
  receipt: SourceIngestionReceipt
}

export interface IngestSourceDocumentRequest {
  name: string
  bytes: Uint8Array<ArrayBuffer>
  signal?: AbortSignal
  ocr?: import('./pdf-ocr').PdfOcrOptions
  onProgress?(progress: import('./pdf-ocr').PdfOcrProgress): void
}

export {
  createBundledPdfOcrRuntimeAssets,
  PDF_OCR_LANGUAGE_CODES
} from './pdf-ocr'
export type {
  PdfOcrLanguage,
  PdfOcrOptions,
  PdfOcrProgress,
  PdfOcrReceipt,
  PdfOcrRuntimeAssets
} from './pdf-ocr'
export {
  MAX_SOURCE_INGESTION_RESOURCES,
  MAX_SOURCE_INGESTION_RESOURCE_BYTES
} from './resources'
export type {
  SourceIngestionResource,
  SourceIngestionResourceKind
} from './resources'

import { OfficeArchive } from './archive'
import { ingestDocx } from './docx'
import { ingestPdf } from './pdf'
import type { PdfOcrReceipt } from './pdf-ocr'
import { ingestPptx } from './pptx'
import { ingestXlsx } from './xlsx'

export async function ingestSourceDocument(
  request: IngestSourceDocumentRequest
): Promise<SourceIngestionResult> {
  if (request.signal?.aborted) {
    throw request.signal.reason ?? new DOMException('Aborted', 'AbortError')
  }
  const format = detectSourceDocumentFormat(request.name)
  if (!format) throw new Error(`Unsupported source document format: ${request.name}`)
  const sourceSha256 = await sha256(request.bytes)
  request.signal?.throwIfAborted()
  let markdown: string
  let warnings: SourceIngestionWarning[]
  let resources: import('./resources').SourceIngestionResource[] = []
  let pageCount: number | undefined
  let slideCount: number | undefined
  let sheetCount: number | undefined
  let requiresOcr = false
  let ocr: PdfOcrReceipt | undefined

  if (format === 'pdf') {
    const result = await ingestPdf(request.bytes, {
      signal: request.signal,
      ocr: request.ocr,
      onOcrProgress: request.onProgress
    })
    ;({ markdown, warnings, pageCount, requiresOcr } = result)
    if (result.ocr) ocr = result.ocr
  } else {
    const archive = new OfficeArchive(request.bytes)
    if (format === 'docx') {
      ;({ markdown, warnings, resources } = ingestDocx(archive))
    } else if (format === 'pptx') {
      const result = ingestPptx(archive)
      ;({ markdown, warnings, resources, slideCount } = result)
    } else {
      const result = ingestXlsx(archive)
      ;({ markdown, warnings, resources, sheetCount } = result)
    }
  }

  request.signal?.throwIfAborted()

  return {
    markdown,
    resources,
    warnings,
    receipt: {
      sourceName: request.name,
      sourceFormat: format,
      sourceBytes: request.bytes.byteLength,
      sourceSha256,
      pageCount,
      slideCount,
      sheetCount,
      textCharacters: markdown.length,
      resourceCount: resources.length,
      resourceBytes: resources.reduce((total, resource) => total + resource.bytes.byteLength, 0),
      requiresOcr,
      ...(ocr ? { ocr } : {})
    }
  }
}

export function detectSourceDocumentFormat(name: string): SourceDocumentFormat | null {
  const pathname = (() => {
    try {
      return new URL(name, 'https://source.invalid/').pathname
    } catch {
      return name
    }
  })()
  const extension = pathname.slice(pathname.lastIndexOf('.') + 1).toLowerCase()
  if (extension === 'pdf' || extension === 'docx' || extension === 'pptx' || extension === 'xlsx') {
    return extension
  }
  return null
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
