import { describe, expect, test, vi } from 'vitest'
import {
  createCitationMetadataApi,
  parseCitationIdentifier
} from '../src/citation-metadata'

describe('citation metadata', () => {
  test('normalizes DOI and arXiv identifiers without guessing arbitrary text', () => {
    expect(parseCitationIdentifier('https://doi.org/10.1145/3290607.3299035')).toEqual({
      kind: 'doi', value: '10.1145/3290607.3299035'
    })
    expect(parseCitationIdentifier('arXiv:1706.03762v7')).toEqual({
      kind: 'arxiv', value: '1706.03762v7'
    })
    expect(parseCitationIdentifier('https://arxiv.org/pdf/hep-th/9901001.pdf')).toEqual({
      kind: 'arxiv', value: 'hep-th/9901001'
    })
    expect(() => parseCitationIdentifier('attention is all you need')).toThrow(/DOI or arXiv/)
  })

  test('projects Crossref metadata through a bounded fixed endpoint', async () => {
    const request = vi.fn(async () => jsonResponse({
      status: 'ok',
      message: {
        type: 'journal-article',
        title: ['A Research Paper'],
        author: [{ given: 'Ada', family: 'Lovelace' }],
        issued: { 'date-parts': [[2024, 5, 1]] },
        'container-title': ['Journal of Tests'],
        volume: '12', issue: '3', page: '10-20', DOI: '10.1234/TEST',
        URL: 'https://untrusted.example/record'
      }
    }))
    const result = await createCitationMetadataApi(request as typeof fetch).lookup({
      kind: 'doi', value: '10.1234/TEST'
    })

    expect(request).toHaveBeenCalledWith(
      'https://api.crossref.org/works/10.1234%2FTEST',
      expect.objectContaining({ credentials: 'omit', redirect: 'error' })
    )
    expect(result).toMatchObject({
      provider: 'Crossref', entryType: 'article', title: 'A Research Paper', year: 2024,
      authors: [{ given: 'Ada', family: 'Lovelace' }],
      containerTitle: 'Journal of Tests', doi: '10.1234/TEST',
      url: 'https://doi.org/10.1234/TEST'
    })
  })

  test('projects arXiv DataCite metadata and reports service throttling', async () => {
    const success = vi.fn(async () => jsonResponse({
      data: { attributes: {
        doi: '10.48550/arXiv.1706.03762',
        titles: [{ title: 'Attention Is All You Need' }],
        creators: [{ givenName: 'Ashish', familyName: 'Vaswani', name: 'Vaswani, Ashish' }],
        publicationYear: 2017,
        publisher: 'arXiv',
        types: { bibtex: 'misc', resourceTypeGeneral: 'Preprint' },
        url: 'https://untrusted.example/paper'
      } }
    }))
    const result = createCitationMetadataApi(success as typeof fetch).lookup({
      kind: 'arxiv', value: '1706.03762'
    })
    await expect(result).resolves.toMatchObject({
      provider: 'DataCite', entryType: 'misc', title: 'Attention Is All You Need',
      authors: [{ given: 'Ashish', family: 'Vaswani' }], year: 2017,
      doi: '10.48550/arXiv.1706.03762', arxivId: '1706.03762',
      url: 'https://arxiv.org/abs/1706.03762'
    })
    expect(success).toHaveBeenCalledWith(
      'https://api.datacite.org/dois/10.48550%2Farxiv.1706.03762',
      expect.objectContaining({ credentials: 'omit', redirect: 'error' })
    )

    const throttled = vi.fn(async () => new Response('', { status: 429 }))
    await expect(createCitationMetadataApi(throttled as typeof fetch).lookup({
      kind: 'arxiv', value: '1706.03762'
    })).rejects.toThrow(/rate limited/)
  })

  test('falls back to DataCite only when Crossref confirms a DOI is absent', async () => {
    const request = vi.fn(async (input: RequestInfo | URL) =>
      String(input).startsWith('https://api.crossref.org/')
        ? new Response('', { status: 404 })
        : jsonResponse({ data: { attributes: {
            doi: '10.5281/zenodo.1234567',
            titles: [{ title: 'A Research Dataset' }],
            creators: [{ name: 'Research Team' }],
            publicationYear: 2025,
            publisher: 'Zenodo',
            types: { bibtex: 'misc', resourceTypeGeneral: 'Dataset' }
          } } }))

    await expect(createCitationMetadataApi(request as typeof fetch).lookup({
      kind: 'doi', value: '10.5281/zenodo.1234567'
    })).resolves.toMatchObject({
      provider: 'DataCite', entryType: 'misc', title: 'A Research Dataset',
      authors: [{ literal: 'Research Team' }], year: 2025, publisher: 'Zenodo',
      doi: '10.5281/zenodo.1234567',
      url: 'https://doi.org/10.5281/zenodo.1234567'
    })
    expect(request.mock.calls.map(([url]) => String(url))).toEqual([
      'https://api.crossref.org/works/10.5281%2Fzenodo.1234567',
      'https://api.datacite.org/dois/10.5281%2Fzenodo.1234567'
    ])
  })

  test('bounds the decoded response bytes even without a content-length header', async () => {
    const oversized = vi.fn(async () => jsonResponse({
      message: { title: ['😀'.repeat(600_000)] }
    }))
    await expect(createCitationMetadataApi(oversized as typeof fetch).lookup({
      kind: 'doi', value: '10.1234/large'
    })).rejects.toThrow(/unexpectedly large/)
  })
})

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  })
}
