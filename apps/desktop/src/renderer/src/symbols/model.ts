export interface TypstSymbol {
  id: string
  category: string
  value: string
  glyph?: string
}

export type TypstSyntaxMode = 'math' | 'markup' | 'code' | 'comment' | 'string' | 'raw'

export const SYMBOL_CATEGORY_LABELS: Record<string, string> = {
  control: 'Control',
  space: 'Space',
  delimiter: 'Delimiters',
  punctuation: 'Punctuation',
  accent: 'Accents',
  quote: 'Quotes',
  prime: 'Primes',
  arithmetic: 'Arithmetic',
  relation: 'Relations',
  setTheory: 'Set theory',
  calculus: 'Calculus',
  logic: 'Logic',
  functionAndCategoryTheory: 'Functions',
  gameTheory: 'Game theory',
  numberTheory: 'Number theory',
  algebra: 'Algebra',
  geometry: 'Geometry',
  astronomical: 'Astronomical',
  currency: 'Currency',
  music: 'Music',
  shape: 'Shapes',
  arrow: 'Arrows',
  greek: 'Greek',
  cyrillic: 'Cyrillic',
  hebrew: 'Hebrew',
  doubleStruck: 'Double struck',
  miscellany: 'Miscellany',
  misc: 'Miscellaneous'
}

const NON_PRINTING_SYMBOL_LABELS: Record<string, string> = {
  'sym.space': '␣',
  'sym.space.en': 'ensp',
  'sym.space.quad': 'emsp',
  'sym.space.fig': 'numsp',
  'sym.space.punct': 'punctsp',
  'sym.space.thin': 'thinsp',
  'sym.space.hair': 'hairsp',
  'sym.space.nobreak': 'nbsp',
  'sym.space.med': 'mmsp',
  'sym.space.nobreak.narrow': 'nnbsp',
  'sym.space.third': '⅓emsp',
  'sym.space.quarter': '¼emsp',
  'sym.space.sixth': '⅙emsp',
  'sym.zws': 'zwsp'
}

export function normalizeSymbolResource(value: unknown): TypstSymbol[] {
  if (!isRecord(value) || !Array.isArray(value.symbols)) {
    throw new Error('Tinymist returned an invalid symbol resource')
  }

  const symbols = value.symbols.flatMap((candidate) => {
    if (
      !isRecord(candidate) ||
      typeof candidate.id !== 'string' ||
      typeof candidate.category !== 'string' ||
      typeof candidate.value !== 'string'
    ) {
      return []
    }

    return [{
      id: candidate.id,
      category: candidate.category,
      value: candidate.value,
      ...(typeof candidate.glyph === 'string' ? { glyph: candidate.glyph } : {})
    }]
  })

  if (symbols.length === 0) {
    throw new Error('Tinymist returned no symbols')
  }

  return symbols
}

export function filterSymbols({
  symbols,
  category,
  query,
  candidateNames
}: {
  symbols: TypstSymbol[]
  category: string | null
  query: string
  candidateNames?: string[] | null
}): TypstSymbol[] {
  const terms = query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/u)
    .filter(Boolean)
  const candidateRanks = candidateNames
    ? new Map(candidateNames.map((name, index) => [stripSymbolPrefix(name), index]))
    : null

  return symbols
    .filter((symbol) => !category || symbol.category === category)
    .filter((symbol) => {
      if (candidateRanks && !candidateRanks.has(stripSymbolPrefix(symbol.id))) {
        return false
      }
      if (terms.length === 0) {
        return true
      }
      const searchText = `${symbol.id} ${symbol.category} ${categoryLabel(symbol.category)}`
        .toLocaleLowerCase()
      return terms.every((term) => searchText.includes(term))
    })
    .sort((left, right) => {
      if (candidateRanks) {
        return (
          (candidateRanks.get(stripSymbolPrefix(left.id)) ?? Number.MAX_SAFE_INTEGER) -
          (candidateRanks.get(stripSymbolPrefix(right.id)) ?? Number.MAX_SAFE_INTEGER)
        )
      }
      return left.id.localeCompare(right.id)
    })
}

export function categoryLabel(category: string): string {
  return SYMBOL_CATEGORY_LABELS[category] ?? category
}

export function symbolDisplayValue(symbol: TypstSymbol): string {
  return NON_PRINTING_SYMBOL_LABELS[symbol.id] ?? symbol.value
}

export function stripSymbolPrefix(id: string): string {
  return id.startsWith('sym.') ? id.slice(4) : id
}

export function createSymbolInsertionText({
  symbol,
  mode,
  source,
  startOffset,
  endOffset
}: {
  symbol: TypstSymbol
  mode: TypstSyntaxMode
  source: string
  startOffset: number
  endOffset: number
}): string {
  const before = source.slice(0, startOffset)
  const after = source.slice(endOffset)
  if (mode === 'math') {
    return separateFromIdentifiers(stripSymbolPrefix(symbol.id), before, after)
  }
  if (mode === 'markup' || mode === 'comment') {
    const expression = `#${symbol.id}`
    return startsWithInlineWhitespace(after) ? expression : `${expression} `
  }
  if (mode === 'code') {
    return separateFromIdentifiers(symbol.id, before, after)
  }
  return symbol.id
}

function separateFromIdentifiers(value: string, before: string, after: string): string {
  return `${endsWithIdentifier(before) ? ' ' : ''}${value}${startsWithIdentifier(after) ? ' ' : ''}`
}

function startsWithInlineWhitespace(value: string): boolean {
  return /^[\p{Zs}\t]/u.test(value)
}

function startsWithIdentifier(value: string): boolean {
  return /^[\p{XID_Start}\p{XID_Continue}_]/u.test(value)
}

function endsWithIdentifier(value: string): boolean {
  return /[\p{XID_Start}\p{XID_Continue}_]$/u.test(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
