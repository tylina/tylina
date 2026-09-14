/// <reference path="../pdfjs-worker.d.ts" />

import { finalizeMarkdown, normalizeInlineText } from './markdown'
import type { SourceIngestionWarning } from './index'

const MAX_PDF_BYTES = 32 * 1024 * 1024
const MAX_PDF_PAGES = 2_000

export interface PdfIngestion {
  markdown: string
  warnings: SourceIngestionWarning[]
  pageCount: number
  requiresOcr: boolean
}

export async function ingestPdf(
  bytes: Uint8Array<ArrayBuffer>,
  signal?: AbortSignal
): Promise<PdfIngestion> {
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
      ...(ownedWorker ? { worker: ownedWorker } : {})
    })
    const document = await loading.promise
    throwIfAborted(signal)
    if (document.numPages > MAX_PDF_PAGES) {
      throw new Error(`The PDF exceeds the ${MAX_PDF_PAGES}-page budget`)
    }
    const blocks: string[] = []
    const warnings: SourceIngestionWarning[] = []
    let pagesWithoutText = 0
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
      if (pageText) {
        if (document.numPages > 1) blocks.push(`## Page ${pageNumber}`)
        blocks.push(pageText)
      } else {
        pagesWithoutText += 1
        warnings.push({
          code: 'pdf-page-without-text',
          message: `PDF page ${pageNumber} has no extractable text layer.`,
          page: pageNumber,
          count: 1
        })
      }
    }
    const requiresOcr = pagesWithoutText > 0
    if (requiresOcr) {
      warnings.push({
        code: 'pdf-ocr-required',
        message: `${pagesWithoutText} PDF page(s) require a separate OCR pass.`,
        count: pagesWithoutText
      })
    }
    return {
      markdown: finalizeMarkdown(blocks),
      warnings,
      pageCount: document.numPages,
      requiresOcr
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

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError')
}
