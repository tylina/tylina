import type { BibliographyEntry } from '../index'

export function expectBibliographyEntries(response: unknown): BibliographyEntry[] {
  if (!isRecord(response) || !Array.isArray(response.bibliographyEntries)) {
    throw new Error('Tinymist sidecar response did not include bibliography entries')
  }
  for (const entry of response.bibliographyEntries) {
    if (
      !isRecord(entry) ||
      typeof entry.key !== 'string' ||
      typeof entry.citationSource !== 'string' ||
      (entry.title !== undefined && typeof entry.title !== 'string')
    ) {
      throw new Error('Tinymist sidecar returned an invalid bibliography entry')
    }
  }
  return response.bibliographyEntries as BibliographyEntry[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
