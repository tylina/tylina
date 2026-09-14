import type {
  BibliographyEntry,
  BibliographyFileEntry
} from '@tylina/document-intelligence'
import type { CitationMetadata } from '@tylina/editor-host/citation-metadata'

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

export type BibliographyDuplicate = {
  reason: 'key' | 'doi' | 'arxiv'
  entry: BibliographyFileEntry
}

export function suggestCitationKey(
  metadata: CitationMetadata,
  existingKeys: Iterable<string> = []
): string {
  const author = metadata.authors[0]
  const authorToken = asciiWords(author?.family ?? author?.literal ?? '').at(-1) ?? 'ref'
  const year = metadata.year ? String(metadata.year) : 'nd'
  const titleToken = asciiWords(metadata.title)
    .find((word) => word.length > 2 && !TITLE_STOP_WORDS.has(word)) ?? ''
  const base = `${authorToken}${year}${titleToken}`.slice(0, 72)
  const used = new Set([...existingKeys].map((key) => key.toLocaleLowerCase('en-US')))
  if (!used.has(base.toLocaleLowerCase('en-US'))) return base
  for (let suffix = 0; suffix < 26; suffix++) {
    const candidate = `${base}${String.fromCharCode(97 + suffix)}`
    if (!used.has(candidate.toLocaleLowerCase('en-US'))) return candidate
  }
  let suffix = 2
  while (used.has(`${base}${suffix}`.toLocaleLowerCase('en-US'))) suffix++
  return `${base}${suffix}`
}

export function isValidBibliographyKey(key: string): boolean {
  return key.length > 0 && key.length <= 128 && !/[\s\u0000-\u001f\u007f,}]/u.test(key)
}

export function createBibTeXEntry(metadata: CitationMetadata, key: string): string {
  if (!isValidBibliographyKey(key)) throw new Error('Citation key contains unsupported characters')
  const fields: Array<[string, string | undefined, boolean?]> = [
    ['title', metadata.title],
    ['author', metadata.authors.length ? metadata.authors.map(formatAuthor).join(' and ') : undefined, true],
    ['year', metadata.year ? String(metadata.year) : undefined],
    [metadata.entryType === 'inproceedings' ? 'booktitle' : 'journal',
      metadata.entryType === 'article' || metadata.entryType === 'inproceedings'
        ? metadata.containerTitle
        : undefined],
    ['publisher', metadata.publisher],
    ['volume', metadata.volume],
    ['number', metadata.number],
    ['pages', metadata.pages],
    ['doi', metadata.doi],
    ['eprint', metadata.arxivId],
    ['archivePrefix', metadata.arxivId ? 'arXiv' : undefined],
    ['url', metadata.url]
  ]
  const body = fields
    .filter((field): field is [string, string, boolean?] => Boolean(field[1]?.trim()))
    .map(([name, value, escaped]) => `  ${name} = {${escaped ? value : escapeBibValue(value)}},`)
    .join('\n')
  return `@${metadata.entryType}{${key},\n${body}\n}`
}

export function appendBibTeXEntry(source: string, entry: string): string {
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  const normalizedEntry = entry.replace(/\r?\n/g, newline)
  if (!source) return `${normalizedEntry}${newline}`
  const separator = source.endsWith(`${newline}${newline}`)
    ? ''
    : source.endsWith(newline) ? newline : `${newline}${newline}`
  return `${source}${separator}${normalizedEntry}${newline}`
}

export function findBibliographyDuplicate(
  entries: readonly BibliographyFileEntry[],
  metadata: CitationMetadata,
  key: string
): BibliographyDuplicate | null {
  const doi = normalizeDoi(metadata.doi)
  const arxiv = normalizeArxiv(metadata.arxivId) ?? arxivFromDoi(doi)
  for (const entry of entries) {
    const entryDoi = normalizeDoi(entry.fields.doi) ?? normalizeDoi(entry.fields.url)
    if (doi && entryDoi === doi) return { reason: 'doi', entry }
    const entryArxiv = normalizeArxiv(entry.fields.eprint) ??
      normalizeArxiv(entry.fields.url) ?? arxivFromDoi(entryDoi)
    if (arxiv && entryArxiv === arxiv) return { reason: 'arxiv', entry }
  }
  const keyed = entries.find((entry) => entry.key === key)
  return keyed ? { reason: 'key', entry: keyed } : null
}

function formatAuthor(author: CitationMetadata['authors'][number]): string {
  if (author.family || author.given) {
    return [author.family, author.given].filter(Boolean).map((part) => escapeBibValue(part!)).join(', ')
  }
  return `{${escapeBibValue(author.literal ?? '')}}`
}

function escapeBibValue(value: string): string {
  return value.normalize('NFC').replace(/[\s\u0000-\u001f\u007f]+/gu, ' ').trim()
    .replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}')
}

function normalizeDoi(value: string | undefined): string | null {
  if (!value) return null
  let candidate = unwrapField(value).trim()
  try {
    const url = new URL(candidate)
    if (url.hostname.toLowerCase().replace(/^www\./, '') === 'doi.org') {
      candidate = decodeURIComponent(url.pathname.slice(1))
    }
  } catch { /* A bare DOI is expected. */ }
  if (candidate.toLowerCase().startsWith('doi:')) candidate = candidate.slice(4)
  return /^10\.\d{4,9}\/\S+$/i.test(candidate) ? candidate.toLocaleLowerCase('en-US') : null
}

function normalizeArxiv(value: string | undefined): string | null {
  if (!value) return null
  let candidate = unwrapField(value).trim()
  try {
    const url = new URL(candidate)
    if (url.hostname.toLowerCase().replace(/^www\./, '') === 'arxiv.org') {
      const parts = url.pathname.split('/').filter(Boolean)
      if (parts[0] === 'abs' || parts[0] === 'pdf') candidate = parts.slice(1).join('/')
    }
  } catch { /* A bare arXiv identifier is expected. */ }
  if (candidate.toLowerCase().startsWith('arxiv:')) candidate = candidate.slice(6)
  candidate = candidate.replace(/\.pdf$/i, '').replace(/v\d+$/i, '')
  return /^\d{4}\.\d{4,5}$/i.test(candidate) || /^[a-z][a-z0-9.-]*\/\d{7}$/i.test(candidate)
    ? candidate.toLocaleLowerCase('en-US')
    : null
}

function arxivFromDoi(doi: string | null): string | null {
  const prefix = '10.48550/arxiv.'
  return doi?.startsWith(prefix) ? normalizeArxiv(doi.slice(prefix.length)) : null
}

function unwrapField(value: string): string {
  let result = value.trim()
  while (result.startsWith('{') && result.endsWith('}')) result = result.slice(1, -1).trim()
  return result
}

function asciiWords(value: string): string[] {
  return value.normalize('NFKD').replace(/\p{Mark}/gu, '').toLocaleLowerCase('en-US')
    .match(/[a-z0-9]+/g) ?? []
}

const TITLE_STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'using'])
