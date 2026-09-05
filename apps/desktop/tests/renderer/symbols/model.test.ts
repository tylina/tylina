import { describe, expect, test } from 'vitest'

import {
  createSymbolInsertionText,
  filterSymbols,
  normalizeSymbolResource,
  type TypstSymbol
} from '../../../../../packages/editor/src/symbols/model'

const symbols: TypstSymbol[] = [
  { id: 'sym.alpha', category: 'greek', value: 'α' },
  { id: 'sym.arrow.r', category: 'arrow', value: '→' },
  { id: 'sym.integral', category: 'calculus', value: '∫' }
]

describe('symbol palette model', () => {
  test('accepts the real Tinymist symbol resource shape and rejects empty resources', () => {
    expect(normalizeSymbolResource({ symbols })).toEqual(symbols)
    expect(() => normalizeSymbolResource({ symbols: [] })).toThrow('no symbols')
    expect(() => normalizeSymbolResource({ value: [] })).toThrow('invalid symbol resource')
  })

  test('filters by metadata and preserves Detypify candidate ranking', () => {
    expect(filterSymbols({ symbols, category: 'greek', query: 'alp' })).toEqual([symbols[0]])
    expect(filterSymbols({
      symbols,
      category: null,
      query: '',
      candidateNames: ['integral', 'alpha']
    })).toEqual([symbols[2], symbols[0]])
  })

  test('uses the Tinymist mode while preserving source token boundaries', () => {
    const insertion = (mode: 'math' | 'markup' | 'comment' | 'code') =>
      createSymbolInsertionText({
        symbol: symbols[0],
        mode,
        source: '  ',
        startOffset: 1,
        endOffset: 1
      })

    expect(insertion('math')).toBe('alpha')
    expect(insertion('markup')).toBe('#sym.alpha;')
    expect(insertion('comment')).toBe('#sym.alpha')
    expect(insertion('code')).toBe('sym.alpha')
  })

  test('terminates Symbol Picker markup expressions without changing surrounding spacing', () => {
    expect(createSymbolInsertionText({
      symbol: symbols[0],
      mode: 'markup',
      source: '中文',
      startOffset: 1,
      endOffset: 1
    })).toBe('#sym.alpha;')

    expect(createSymbolInsertionText({
      symbol: symbols[0],
      mode: 'markup',
      source: '中 ',
      startOffset: 1,
      endOffset: 1
    })).toBe('#sym.alpha;')

    expect(createSymbolInsertionText({
      symbol: symbols[0],
      mode: 'markup',
      source: '中\n',
      startOffset: 1,
      endOffset: 1
    })).toBe('#sym.alpha;')
  })
})
