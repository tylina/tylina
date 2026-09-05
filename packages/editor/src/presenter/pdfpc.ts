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

export function parsePdfpcFileMetadata(value: unknown): PdfpcFileMetadata | null {
  const candidate = unwrapPdfpcCandidate(parseJsonValue(value))
  if (!candidate || !Array.isArray(candidate.pages)) return null

  const pages = candidate.pages.flatMap((page) => {
    if (!isRecord(page) || !isPageIndex(page.idx)) return []

    const parsed: PdfpcPageMetadata = { idx: page.idx }
    if (typeof page.label === 'string' || typeof page.label === 'number') {
      parsed.label = String(page.label)
    }
    if (isNonNegativeInteger(page.overlay)) parsed.overlay = page.overlay
    if (typeof page.forcedOverlay === 'boolean') {
      parsed.forcedOverlay = page.forcedOverlay
    }
    if (typeof page.hidden === 'boolean') parsed.hidden = page.hidden
    if (typeof page.note === 'string') parsed.note = page.note
    return [parsed]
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
  value: unknown
): Map<number, string> {
  const metadata = parsePdfpcFileMetadata(value)
  const notes = new Map<number, string>()
  for (const page of metadata?.pages ?? []) {
    if (page.note !== undefined) notes.set(page.idx, page.note)
  }
  return notes
}

function parseJsonValue(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return null
  }
}

function unwrapPdfpcCandidate(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const candidate = unwrapPdfpcCandidate(entry)
      if (candidate) return candidate
    }
    return null
  }
  if (!isRecord(value)) return null
  if (Array.isArray(value.pages)) return value
  return 'value' in value ? unwrapPdfpcCandidate(value.value) : null
}

function isPageIndex(value: unknown): value is number {
  return isNonNegativeInteger(value)
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
