import type { BibliographyEntry } from '@tylina/document-intelligence'

export function filterBibliographyEntries(
  entries: BibliographyEntry[],
  query: string
): BibliographyEntry[] {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  if (!normalizedQuery) return entries
  return entries.filter((entry) =>
    entry.key.toLocaleLowerCase().includes(normalizedQuery) ||
    entry.title?.toLocaleLowerCase().includes(normalizedQuery)
  )
}
