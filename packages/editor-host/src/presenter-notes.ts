import { normalizeTinymistExportResponse } from './tinymist-export-response'

export interface PdfpcPageMetadata {
  idx: number
  label?: string
  overlay?: number
  forcedOverlay?: boolean
  hidden?: boolean
  note?: string
}

export interface PdfpcFileMetadata {
  pdfpcFormat?: number
  disableMarkdown?: boolean
  duration?: number
  noteFontSize?: number
  pages: PdfpcPageMetadata[]
}

export function parsePdfpcFileMetadata(candidate: unknown): PdfpcFileMetadata {
  if (!isRecord(candidate) || !Array.isArray(candidate.pages)) {
    throw new Error('Speaker notes are not valid PDFPC metadata.')
  }

  const pages = candidate.pages.map((page) => {
    if (
      !isRecord(page) ||
      !isNonNegativeInteger(page.idx) ||
      ('note' in page && typeof page.note !== 'string')
    ) {
      throw new Error('Speaker notes contain an invalid physical page or note.')
    }

    const parsed: PdfpcPageMetadata = { idx: page.idx }
    if (typeof page.label === 'string' || typeof page.label === 'number') {
      parsed.label = String(page.label)
    }
    if (isNonNegativeInteger(page.overlay)) parsed.overlay = page.overlay
    if (typeof page.forcedOverlay === 'boolean') parsed.forcedOverlay = page.forcedOverlay
    if (typeof page.hidden === 'boolean') parsed.hidden = page.hidden
    if (typeof page.note === 'string') parsed.note = page.note
    return parsed
  })

  return {
    pages,
    ...(isNonNegativeInteger(candidate.pdfpcFormat)
      ? { pdfpcFormat: candidate.pdfpcFormat }
      : {}),
    ...(typeof candidate.disableMarkdown === 'boolean'
      ? { disableMarkdown: candidate.disableMarkdown }
      : {}),
    ...(isFiniteNumber(candidate.duration) && candidate.duration >= 0
      ? { duration: candidate.duration }
      : {}),
    ...(isFiniteNumber(candidate.noteFontSize) && candidate.noteFontSize > 0
      ? { noteFontSize: candidate.noteFontSize }
      : {})
  }
}

export function createPdfpcNotesByPageIndex(
  metadata: PdfpcFileMetadata
): Map<number, string> {
  const notes = new Map<number, string>()
  for (const page of metadata.pages) {
    if (page.note !== undefined) notes.set(page.idx, page.note)
  }
  return notes
}

export function readPresenterNotesResponse(result: unknown): Map<number, string> {
  const response = normalizeTinymistExportResponse(result)
  if ('items' in response || !response.data) {
    throw new Error('Tinymist returned no presenter notes data.')
  }
  let values: unknown
  try {
    const binary = globalThis.atob(response.data)
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    values = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new Error('Tinymist returned invalid presenter notes data.')
  }
  if (!Array.isArray(values)) {
    throw new Error('Tinymist returned an invalid presenter notes query result.')
  }
  if (values.length === 0) return new Map()
  if (values.length !== 1) {
    throw new Error('The document contains more than one PDFPC notes record.')
  }
  const element: unknown = values[0]
  const metadata = isRecord(element) && 'value' in element ? element.value : undefined
  return createPdfpcNotesByPageIndex(parsePdfpcFileMetadata(metadata))
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
