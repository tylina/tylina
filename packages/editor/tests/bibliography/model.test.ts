import { describe, expect, test } from 'vitest'
import type { BibliographyFileEntry } from '@tylina/document-intelligence'
import type { CitationMetadata } from '@tylina/editor-host/citation-metadata'
import {
  appendBibTeXEntry,
  createBibTeXEntry,
  findBibliographyDuplicate,
  isValidBibliographyKey,
  suggestCitationKey
} from '../../src/bibliography/model'

const metadata: CitationMetadata = {
  provider: 'Crossref',
  entryType: 'article',
  title: 'Attention {Is} All You Need',
  authors: [{ given: 'Ashish', family: 'Vaswani' }],
  year: 2017,
  containerTitle: 'Advances in Neural Information Processing Systems',
  pages: '5998-6008',
  doi: '10.1234/Example',
  arxivId: '1706.03762v7',
  url: 'https://doi.org/10.1234/Example'
}

describe('bibliography import model', () => {
  test('creates stable unique keys and parser-safe BibTeX', () => {
    expect(suggestCitationKey(metadata)).toBe('vaswani2017attention')
    expect(suggestCitationKey(metadata, ['vaswani2017attention']))
      .toBe('vaswani2017attentiona')
    expect(isValidBibliographyKey('vaswani:2017-attention')).toBe(true)
    expect(isValidBibliographyKey('bad key')).toBe(false)

    expect(createBibTeXEntry(metadata, 'vaswani2017attention')).toBe(`@article{vaswani2017attention,
  title = {Attention \\{Is\\} All You Need},
  author = {Vaswani, Ashish},
  year = {2017},
  journal = {Advances in Neural Information Processing Systems},
  pages = {5998-6008},
  doi = {10.1234/Example},
  eprint = {1706.03762v7},
  archivePrefix = {arXiv},
  url = {https://doi.org/10.1234/Example},
}`)
  })

  test('preserves the bibliography line ending and existing trailing bytes', () => {
    expect(appendBibTeXEntry('@misc{old}\r\n', '@misc{new}'))
      .toBe('@misc{old}\r\n\r\n@misc{new}\r\n')
    expect(appendBibTeXEntry('', '@misc{new}')).toBe('@misc{new}\n')
  })

  test('deduplicates canonical DOI and arXiv identities before key collisions', () => {
    const entries: BibliographyFileEntry[] = [{
      key: 'different', kind: 'article', citationSource: '@different',
      fields: { doi: 'https://doi.org/10.1234/EXAMPLE' }
    }, {
      key: 'preprint', kind: 'misc', citationSource: '@preprint',
      fields: { eprint: '{1706.03762}' }
    }, {
      key: 'same-key', kind: 'misc', citationSource: '@same-key', fields: {}
    }]
    expect(findBibliographyDuplicate(entries, metadata, 'new-key')).toMatchObject({
      reason: 'doi', entry: { key: 'different' }
    })
    expect(findBibliographyDuplicate(entries, {
      ...metadata, doi: undefined, arxivId: '1706.03762v2'
    }, 'new-key')).toMatchObject({
      reason: 'arxiv', entry: { key: 'preprint' }
    })
    expect(findBibliographyDuplicate(entries, {
      ...metadata, doi: undefined, arxivId: undefined
    }, 'same-key')).toMatchObject({ reason: 'key' })
  })
})
