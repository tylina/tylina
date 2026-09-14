/// <reference path="../pdfjs-worker.d.ts" />

import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'

import { finalizeMarkdown, normalizeInlineText } from './markdown'
import type { SourceIngestionWarning } from './index'
import {
  createTesseractOcrProvider,
  PDF_OCR_LANGUAGE_CODES,
  type PdfOcrOptions,
  type PdfOcrProgress,
  type PdfOcrProviderFactory,
  type PdfOcrReceipt
} from './pdf-ocr'
import { rasterizePdfPage, type PdfRasterizedPage } from './pdf-raster'

export type { PdfOcrProvider } from './pdf-ocr'

const MAX_PDF_BYTES = 32 * 1024 * 1024
const MAX_PDF_PAGES = 2_000
const DEFAULT_OCR_PAGES = 20
const MAX_OCR_PAGES = 50
const DEFAULT_OCR_PPI = 144
const MIN_OCR_PPI = 96
const MAX_OCR_PPI = 300
const MAX_OCR_TOTAL_PIXELS = 120_000_000
const LOW_OCR_CONFIDENCE = 65

export interface PdfIngestion {
  markdown: string
  warnings: SourceIngestionWarning[]
  pageCount: number
  requiresOcr: boolean
  ocr?: PdfOcrReceipt
}

export interface PdfIngestionOptions {
  signal?: AbortSignal
  ocr?: PdfOcrOptions
  onOcrProgress?(progress: PdfOcrProgress): void
}

export interface PdfIngestionDependencies {
  createOcrProvider?: PdfOcrProviderFactory
  rasterizePage?: typeof rasterizePdfPage
}

export async function ingestPdf(
  bytes: Uint8Array<ArrayBuffer>,
  options: PdfIngestionOptions = {},
  dependencies: PdfIngestionDependencies = {}
): Promise<PdfIngestion> {
  const { signal } = options
  const ocr = normalizeOcrOptions(options.ocr)
  if (bytes.byteLength > MAX_PDF_BYTES) throw new Error('The PDF exceeds the 32 MB input budget')
  throwIfAborted(signal)
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  throwIfAborted(signal)
  let ownedWorker: InstanceType<typeof pdfjs.PDFWorker> | null = null
  let ownedWorkerPort: Worker | null = null
  let loading: ReturnType<typeof pdfjs.getDocument> | null = null
  try {
    if (typeof Worker === 'undefined') {
      await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    } else {
      ownedWorkerPort = new Worker(new URL('./pdfjs-worker.ts', import.meta.url), {
        type: 'module',
        name: 'Tylina PDF parser'
      })
      ownedWorker = pdfjs.PDFWorker.create({ port: ownedWorkerPort })
    }
    throwIfAborted(signal)
    loading = pdfjs.getDocument({
      data: bytes.slice(),
      disableFontFace: true,
      useSystemFonts: false,
      verbosity: 0,
      ...(ownedWorker ? { worker: ownedWorker } : {})
    })
    const document = await loading.promise
    throwIfAborted(signal)
    if (document.numPages > MAX_PDF_PAGES) {
      throw new Error(`The PDF exceeds the ${MAX_PDF_PAGES}-page budget`)
    }
    const warnings: SourceIngestionWarning[] = []
    const pageTexts: Array<string | null> = []
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      throwIfAborted(signal)
      const page = await document.getPage(pageNumber)
      let content: Awaited<ReturnType<typeof page.getTextContent>>
      try {
        content = await page.getTextContent({ disableNormalization: false })
      } finally {
        page.cleanup()
      }
      throwIfAborted(signal)
      const lines: string[] = []
      let current = ''
      for (const item of content.items) {
        if (!('str' in item)) continue
        current += item.str
        if (item.hasEOL) {
          const line = normalizeInlineText(current)
          if (line) lines.push(line)
          current = ''
        } else if (item.str && !item.str.endsWith(' ')) {
          current += ' '
        }
      }
      const finalLine = normalizeInlineText(current)
      if (finalLine) lines.push(finalLine)
      const pageText = lines.join('\n\n')
      pageTexts.push(pageText || null)
    }

    const missingPages = pageTexts
      .map((text, index) => text === null ? index + 1 : null)
      .filter((pageNumber): pageNumber is number => pageNumber !== null)
    const ocrReceipt = ocr && missingPages.length > 0
      ? await recognizeMissingPages({
          document,
          pageTexts,
          missingPages,
          options: ocr,
          signal,
          warnings,
          onProgress: options.onOcrProgress,
          createProvider: dependencies.createOcrProvider ?? createTesseractOcrProvider,
          rasterizePage: dependencies.rasterizePage ?? rasterizePdfPage
        })
      : undefined

    const unresolvedPages = pageTexts
      .map((text, index) => text === null ? index + 1 : null)
      .filter((pageNumber): pageNumber is number => pageNumber !== null)
    for (const pageNumber of unresolvedPages) {
      warnings.push({
        code: 'pdf-page-without-text',
        message: `PDF page ${pageNumber} has no extractable or recognized text.`,
        page: pageNumber,
        count: 1
      })
    }
    const requiresOcr = unresolvedPages.length > 0
    if (requiresOcr) {
      warnings.push({
        code: 'pdf-ocr-required',
        message: `${unresolvedPages.length} PDF page(s) still require OCR or manual transcription.`,
        count: unresolvedPages.length
      })
    }
    const blocks: string[] = []
    for (let index = 0; index < pageTexts.length; index += 1) {
      const pageText = pageTexts[index]
      if (!pageText) continue
      if (document.numPages > 1) blocks.push(`## Page ${index + 1}`)
      blocks.push(pageText)
    }
    return {
      markdown: finalizeMarkdown(blocks),
      warnings,
      pageCount: document.numPages,
      requiresOcr,
      ...(ocrReceipt ? { ocr: ocrReceipt } : {})
    }
  } finally {
    try {
      await loading?.destroy()
    } finally {
      ownedWorker?.destroy()
      ownedWorkerPort?.terminate()
    }
  }
}

async function recognizeMissingPages({
  document,
  pageTexts,
  missingPages,
  options,
  signal,
  warnings,
  onProgress,
  createProvider,
  rasterizePage
}: {
  document: PDFDocumentProxy
  pageTexts: Array<string | null>
  missingPages: readonly number[]
  options: Required<Pick<PdfOcrOptions, 'mode' | 'languages' | 'maxPages' | 'rasterPpi'>> &
    Pick<PdfOcrOptions, 'runtimeAssets'>
  signal?: AbortSignal
  warnings: SourceIngestionWarning[]
  onProgress?: (progress: PdfOcrProgress) => void
  createProvider: PdfOcrProviderFactory
  rasterizePage: (page: PDFPageProxy, ppi: number) => Promise<PdfRasterizedPage>
}): Promise<PdfOcrReceipt | undefined> {
  const pagesToAttempt = missingPages.slice(0, options.maxPages)
  for (const pageNumber of missingPages.slice(options.maxPages)) {
    warnings.push({
      code: 'pdf-ocr-page-budget-exceeded',
      message: `PDF page ${pageNumber} was not recognized because the ${options.maxPages}-page OCR budget was reached.`,
      page: pageNumber,
      limit: options.maxPages
    })
  }
  if (pagesToAttempt.length === 0) return undefined

  let completedPages = 0
  let provider
  try {
    provider = await createProvider({
      languages: options.languages,
      runtimeAssets: options.runtimeAssets,
      signal,
      onModelProgress: (progress) => onProgress?.({
        phase: 'model',
        progress,
        completedPages,
        totalPages: pagesToAttempt.length
      })
    })
  } catch (error) {
    throwIfAborted(signal)
    warnings.push({
      code: 'pdf-ocr-provider-failed',
      message: `OCR could not start: ${errorMessage(error)}`,
      count: pagesToAttempt.length
    })
    return undefined
  }

  let attemptedPages = 0
  let recognizedPages = 0
  let totalPixels = 0
  const confidences: number[] = []
  try {
    for (const pageNumber of pagesToAttempt) {
      throwIfAborted(signal)
      const page = await document.getPage(pageNumber)
      let raster: PdfRasterizedPage | null = null
      try {
        raster = await rasterizePage(page, options.rasterPpi)
        if (totalPixels + raster.pixels > MAX_OCR_TOTAL_PIXELS) {
          warnings.push({
            code: 'pdf-ocr-pixel-budget-exceeded',
            message: `PDF page ${pageNumber} was not recognized because the OCR pixel budget was reached.`,
            page: pageNumber,
            limit: MAX_OCR_TOTAL_PIXELS
          })
          continue
        }
        totalPixels += raster.pixels
        attemptedPages += 1
        const result = await provider.recognize(raster.image, {
          page: pageNumber,
          signal,
          onProgress: (progress) => onProgress?.({
            phase: 'page',
            page: pageNumber,
            progress,
            completedPages,
            totalPages: pagesToAttempt.length
          })
        })
        const text = normalizeOcrText(result.text)
        const confidence = normalizeConfidence(result.confidence)
        if (!text) {
          warnings.push({
            code: 'pdf-ocr-empty',
            message: `OCR found no readable text on PDF page ${pageNumber}.`,
            page: pageNumber,
            ...(confidence !== undefined ? { confidence } : {})
          })
          continue
        }
        pageTexts[pageNumber - 1] = text
        recognizedPages += 1
        if (confidence !== undefined) confidences.push(confidence)
        warnings.push({
          code: 'pdf-page-ocr-recognized',
          message: `PDF page ${pageNumber} was recognized locally with ${provider.provider}.`,
          page: pageNumber,
          ...(confidence !== undefined ? { confidence } : {}),
          provider: provider.provider
        })
        if (confidence !== undefined && confidence < LOW_OCR_CONFIDENCE) {
          warnings.push({
            code: 'pdf-ocr-low-confidence',
            message: `OCR confidence for PDF page ${pageNumber} is ${confidence}%; verify the recognized text.`,
            page: pageNumber,
            confidence,
            provider: provider.provider
          })
        }
      } catch (error) {
        throwIfAborted(signal)
        warnings.push({
          code: 'pdf-ocr-page-failed',
          message: `OCR failed on PDF page ${pageNumber}: ${errorMessage(error)}`,
          page: pageNumber,
          provider: provider.provider
        })
      } finally {
        raster?.dispose()
        page.cleanup()
        completedPages += 1
      }
    }
  } finally {
    await provider.terminate()
  }

  const averageConfidence = confidences.length > 0
    ? Math.round(confidences.reduce((sum, value) => sum + value, 0) / confidences.length)
    : undefined
  return {
    provider: provider.provider,
    providerVersion: provider.providerVersion,
    ...(provider.modelVersion ? { modelVersion: provider.modelVersion } : {}),
    languages: [...options.languages],
    rasterPpi: options.rasterPpi,
    attemptedPages,
    recognizedPages,
    ...(averageConfidence !== undefined ? { averageConfidence } : {})
  }
}

function normalizeOcrOptions(options?: PdfOcrOptions): (
  Required<Pick<PdfOcrOptions, 'mode' | 'languages' | 'maxPages' | 'rasterPpi'>> &
  Pick<PdfOcrOptions, 'runtimeAssets'>
) | undefined {
  if (!options) return undefined
  if (options.mode !== 'missing-pages') throw new Error('Unsupported PDF OCR mode')
  const languages = [...new Set(options.languages)]
  if (languages.length === 0) throw new Error('Choose at least one OCR language')
  if (languages.some((language) => !PDF_OCR_LANGUAGE_CODES.includes(language))) {
    throw new Error('The requested OCR language is not bundled')
  }
  const maxPages = options.maxPages ?? DEFAULT_OCR_PAGES
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > MAX_OCR_PAGES) {
    throw new Error(`PDF OCR pages must be an integer from 1 to ${MAX_OCR_PAGES}`)
  }
  const rasterPpi = options.rasterPpi ?? DEFAULT_OCR_PPI
  if (!Number.isFinite(rasterPpi) || rasterPpi < MIN_OCR_PPI || rasterPpi > MAX_OCR_PPI) {
    throw new Error(`PDF OCR resolution must be from ${MIN_OCR_PPI} to ${MAX_OCR_PPI} PPI`)
  }
  return {
    mode: options.mode,
    languages,
    maxPages,
    rasterPpi,
    ...(options.runtimeAssets ? { runtimeAssets: options.runtimeAssets } : {})
  }
}

function normalizeOcrText(text: string): string {
  return text
    .split(/\r?\n/u)
    .map(normalizeInlineText)
    .filter(Boolean)
    .join('\n')
}

function normalizeConfidence(confidence?: number): number | undefined {
  if (confidence === undefined || !Number.isFinite(confidence)) return undefined
  return Math.round(Math.max(0, Math.min(100, confidence)))
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError')
}
