import { describe, expect, test } from 'vitest'

import { filterBibliographyEntries } from '../../../../../packages/editor/src/bibliography/model'

const entries = [{
  key: 'knuth1984',
  title: 'Literate Programming',
  citationSource: '@knuth1984'
}, {
  key: 'DBLP:books/lib/Knuth86a',
  title: 'The TeXbook',
  citationSource: '#cite(label("DBLP:books/lib/Knuth86a"))'
}]

describe('bibliography model', () => {
  test('filters provider entries by citation key or compiled title', () => {
    expect(filterBibliographyEntries(entries, 'literate')).toEqual([entries[0]])
    expect(filterBibliographyEntries(entries, 'dblp')).toEqual([entries[1]])
    expect(filterBibliographyEntries(entries, '  ')).toBe(entries)
  })
})
