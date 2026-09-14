export const CITATION_METADATA_CHANNELS = {
  lookup: 'tylina:citation-metadata:lookup'
} as const

export type CitationIdentifier =
  | { kind: 'doi'; value: string }
  | { kind: 'arxiv'; value: string }

export interface CitationMetadataAuthor {
  family?: string
  given?: string
  literal?: string
}

export interface CitationMetadata {
  provider: 'Crossref' | 'DataCite'
  entryType: 'article' | 'book' | 'inproceedings' | 'misc'
  title: string
  authors: CitationMetadataAuthor[]
  year?: number
  containerTitle?: string
  publisher?: string
  volume?: string
  number?: string
  pages?: string
  doi?: string
  arxivId?: string
  url?: string
}

export interface CitationMetadataApi {
  lookup(identifier: CitationIdentifier): Promise<CitationMetadata>
}

export function parseCitationIdentifier(input: string): CitationIdentifier {
  const value = input.trim()
  if (!value || value.length > 512 || hasControlOrWhitespace(value)) {
    throw new Error('Enter one DOI or arXiv identifier')
  }

  const urlValue = value.includes('://')
    ? value
    : value.toLowerCase().startsWith('doi.org/') ||
        value.toLowerCase().startsWith('www.doi.org/') ||
        value.toLowerCase().startsWith('arxiv.org/') ||
        value.toLowerCase().startsWith('www.arxiv.org/')
      ? `https://${value}`
      : null
  if (urlValue) {
    let url: URL
    try { url = new URL(urlValue) }
    catch { throw new Error('Enter a valid DOI or arXiv address') }
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'doi.org') {
      try { return requireDoi(decodeURIComponent(url.pathname.slice(1))) }
      catch (error) {
        if (error instanceof URIError) throw new Error('Enter a valid DOI address')
        throw error
      }
    }
    if (host === 'arxiv.org') {
      const parts = url.pathname.split('/').filter(Boolean)
      if ((parts[0] === 'abs' || parts[0] === 'pdf') && parts[1]) {
        return requireArxiv(parts.slice(1).join('/').replace(/\.pdf$/i, ''))
      }
    }
    throw new Error('Enter a doi.org or arxiv.org address')
  }

  const lower = value.toLowerCase()
  if (lower.startsWith('doi:')) return requireDoi(value.slice(4))
  if (lower.startsWith('arxiv:')) return requireArxiv(value.slice(6))
  if (lower.startsWith('10.')) return requireDoi(value)
  return requireArxiv(value)
}

export function createCitationMetadataApi(
  request: typeof fetch = fetch
): CitationMetadataApi {
  return {
    async lookup(identifier) {
      const signal = AbortSignal.timeout(15_000)
      return identifier.kind === 'doi'
        ? lookupDoi(request, identifier.value, signal)
        : lookupArxivDataCite(request, identifier.value, signal)
    }
  }
}

async function lookupDoi(
  request: typeof fetch,
  doi: string,
  signal: AbortSignal
): Promise<CitationMetadata> {
  try {
    return await lookupCrossref(request, doi, signal)
  } catch (error) {
    if (!(error instanceof CitationMetadataNotFoundError)) throw error
    return lookupDataCite(request, doi, signal)
  }
}

function requireDoi(input: string): CitationIdentifier {
  const value = input.trim()
  if (!/^10\.\d{4,9}\/\S+$/i.test(value) || hasControlOrWhitespace(value)) {
    throw new Error('Enter a valid DOI, for example 10.1145/3290607.3299035')
  }
  return { kind: 'doi', value }
}

function requireArxiv(input: string): CitationIdentifier {
  const value = input.trim()
  const modern = /^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(value)
  const legacy = /^[a-z][a-z0-9.-]*\/\d{7}(?:v\d+)?$/i.test(value)
  if (!modern && !legacy) {
    throw new Error('Enter a valid arXiv identifier, for example 1706.03762')
  }
  return { kind: 'arxiv', value }
}

function hasControlOrWhitespace(value: string): boolean {
  return /[\s\u0000-\u001f\u007f]/u.test(value)
}

async function lookupCrossref(
  request: typeof fetch,
  doi: string,
  signal: AbortSignal
): Promise<CitationMetadata> {
  const payload = await fetchJson(request, `https://api.crossref.org/works/${encodeURIComponent(doi)}`, signal)
  const message = record(record(payload)?.message)
  if (!message) throw new Error('Crossref returned no metadata for this DOI')
  const title = firstString(message.title)
  if (!title) throw new Error('Crossref returned a record without a title')
  const type = string(message.type)
  const authors: CitationMetadataAuthor[] = Array.isArray(message.author)
    ? message.author.flatMap<CitationMetadataAuthor>((author: unknown) => {
        const item = record(author)
        if (!item) return []
        const family = string(item.family), given = string(item.given)
        const literal = string(item.name)
        return family || given
          ? [{ ...(family ? { family } : {}), ...(given ? { given } : {}) }]
          : literal ? [{ literal }] : []
      })
    : []
  return compactMetadata({
    provider: 'Crossref',
    entryType: crossrefEntryType(type),
    title,
    authors,
    year: dateYear(message.issued) ?? dateYear(message.published) ?? dateYear(message.created),
    containerTitle: firstString(message['container-title']),
    publisher: string(message.publisher),
    volume: string(message.volume),
    number: string(message.issue),
    pages: string(message.page),
    doi: string(message.DOI) ?? doi,
    url: canonicalIdentifierUrl('doi', doi)
  })
}

async function lookupArxivDataCite(
  request: typeof fetch,
  arxivId: string,
  signal: AbortSignal
): Promise<CitationMetadata> {
  const canonicalArxivId = arxivId.replace(/v\d+$/i, '')
  const arxivDoi = `10.48550/arxiv.${canonicalArxivId}`
  return lookupDataCite(request, arxivDoi, signal, canonicalArxivId)
}

async function lookupDataCite(
  request: typeof fetch,
  doi: string,
  signal: AbortSignal,
  arxivId?: string
): Promise<CitationMetadata> {
  const payload = await fetchJson(
    request,
    `https://api.datacite.org/dois/${encodeURIComponent(doi)}`,
    signal
  )
  const attributes = record(record(payload)?.data)?.attributes
  const item = record(attributes)
  const title = firstRecordString(item?.titles, 'title')
  if (!item || !title) throw new Error('DataCite returned a record without a title')
  const authors: CitationMetadataAuthor[] = Array.isArray(item.creators)
    ? item.creators.flatMap<CitationMetadataAuthor>((author: unknown) => {
        const creator = record(author)
        if (!creator) return []
        const family = string(creator.familyName), given = string(creator.givenName)
        const literal = string(creator.name)
        return family || given
          ? [{ ...(family ? { family } : {}), ...(given ? { given } : {}) }]
          : literal ? [{ literal }] : []
      })
    : []
  const container = record(item.container)
  return compactMetadata({
    provider: 'DataCite',
    entryType: dataCiteEntryType(record(item.types)),
    title,
    authors,
    year: integer(item.publicationYear) ?? yearString(item.published),
    containerTitle: string(container?.title),
    publisher: string(item.publisher),
    volume: string(container?.volume),
    number: string(container?.issue),
    pages: dataCitePages(container),
    doi: string(item.doi) ?? doi,
    arxivId,
    url: canonicalIdentifierUrl(arxivId ? 'arxiv' : 'doi', arxivId ?? doi)
  })
}

async function fetchJson(
  request: typeof fetch,
  url: string,
  signal: AbortSignal
): Promise<unknown> {
  let response: Response
  try {
    response = await request(url, {
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      signal
    })
  } catch (error) {
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      throw new Error('Citation lookup timed out')
    }
    throw new Error('Citation metadata service is unavailable', { cause: error })
  }
  if (!response.ok) {
    if (response.status === 404) throw new CitationMetadataNotFoundError()
    if (response.status === 429) throw new Error('Citation lookup is rate limited; wait a moment and try again')
    throw new Error(`Citation metadata service returned HTTP ${response.status}`)
  }
  const contentLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > 2 * 1024 * 1024) {
    throw new Error('Citation metadata response is unexpectedly large')
  }
  const text = await readBoundedResponseText(response, 2 * 1024 * 1024)
  try { return JSON.parse(text) as unknown }
  catch { throw new Error('Citation metadata service returned invalid JSON') }
}

class CitationMetadataNotFoundError extends Error {
  constructor() {
    super('No citation metadata was found for this identifier')
    this.name = 'CitationMetadataNotFoundError'
  }
}

async function readBoundedResponseText(response: Response, limit: number): Promise<string> {
  if (!response.body) {
    const text = await response.text()
    if (new TextEncoder().encode(text).length > limit) {
      throw new Error('Citation metadata response is unexpectedly large')
    }
    return text
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) {
        await reader.cancel().catch(() => undefined)
        throw new Error('Citation metadata response is unexpectedly large')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { throw new Error('Citation metadata service returned invalid UTF-8') }
}

function canonicalIdentifierUrl(kind: CitationIdentifier['kind'], value: string): string {
  const path = value.split('/').map((segment) => encodeURIComponent(segment)).join('/')
  return kind === 'doi'
    ? `https://doi.org/${path}`
    : `https://arxiv.org/abs/${path}`
}

function crossrefEntryType(type: string | undefined): CitationMetadata['entryType'] {
  if (type === 'book' || type === 'monograph' || type === 'edited-book' || type === 'reference-book') return 'book'
  if (type === 'proceedings-article' || type === 'book-chapter' || type === 'reference-entry') return 'inproceedings'
  if (type === 'journal-article' || type === 'posted-content') return 'article'
  return 'misc'
}

function dataCiteEntryType(types: Record<string, unknown> | null): CitationMetadata['entryType'] {
  const bibtex = string(types?.bibtex)?.toLowerCase()
  if (bibtex === 'book') return 'book'
  if (bibtex === 'inproceedings' || bibtex === 'conference') return 'inproceedings'
  if (bibtex === 'article') return 'article'
  return 'misc'
}

function dataCitePages(container: Record<string, unknown> | null): string | undefined {
  const first = string(container?.firstPage)
  const last = string(container?.lastPage)
  if (!first) return undefined
  return last && last !== first ? `${first}-${last}` : first
}

function dateYear(value: unknown): number | undefined {
  const parts = record(value)?.['date-parts']
  return Array.isArray(parts) && Array.isArray(parts[0]) ? integer(parts[0][0]) : undefined
}

function compactMetadata(metadata: CitationMetadata): CitationMetadata {
  return Object.fromEntries(Object.entries(metadata).filter(([, value]) =>
    value !== undefined && value !== '')) as unknown as CitationMetadata
}

function firstString(value: unknown): string | undefined {
  return Array.isArray(value) ? string(value[0]) : string(value)
}

function string(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function integer(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : undefined
}

function yearString(value: unknown): number | undefined {
  const match = string(value)?.match(/^(\d{4})/u)
  return match ? integer(Number(match[1])) : undefined
}

function firstRecordString(value: unknown, field: string): string | undefined {
  if (!Array.isArray(value)) return undefined
  return string(record(value[0])?.[field])
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? value as Record<string, unknown>
    : null
}
