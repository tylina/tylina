import type { BibliographyFileInspection } from '../index'

export function expectBibliographyFileInspection(
  response: unknown
): BibliographyFileInspection {
  if (!isRecord(response) || !isRecord(response.bibliographyFileInspection) ||
      !Array.isArray(response.bibliographyFileInspection.entries)) {
    throw new Error('Tinymist sidecar response did not include a bibliography file inspection')
  }
  for (const entry of response.bibliographyFileInspection.entries) {
    if (!isRecord(entry) || typeof entry.key !== 'string' ||
        typeof entry.kind !== 'string' || typeof entry.citationSource !== 'string' ||
        !isStringRecord(entry.fields)) {
      throw new Error('Tinymist sidecar returned an invalid bibliography file entry')
    }
  }
  return response.bibliographyFileInspection as unknown as BibliographyFileInspection
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === 'string')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
