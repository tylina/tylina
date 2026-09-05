import { describe, expect, test } from 'vitest'

import {
  nextDocumentWordBoundaryOffset,
  nextSourceOffset,
  previousDocumentWordBoundaryOffset,
  previousSourceOffset,
  removeLastSourceGrapheme
} from '../../../../../packages/editor/src/editor/source-text'

describe('Document source character boundaries', () => {
  test.each([
    ['combining mark', 'e\u0301'],
    ['emoji modifier', '👍🏽'],
    ['emoji ZWJ sequence', '👨‍👩‍👧‍👦'],
    ['regional indicator pair', '🇨🇳']
  ])('keeps a %s grapheme atomic', (_name, grapheme) => {
    const source = `${grapheme}x`

    expect(nextSourceOffset(source, 0)).toBe(grapheme.length)
    expect(previousSourceOffset(source, grapheme.length)).toBe(0)
  })

  test('removes one complete trailing grapheme from transient input', () => {
    expect(removeLastSourceGrapheme('A👨‍👩‍👧‍👦')).toBe('A')
    expect(removeLastSourceGrapheme('Ae\u0301')).toBe('A')
    expect(removeLastSourceGrapheme('')).toBe('')
  })

  test.each([
    ['combining mark', 'e\u0301'],
    ['keycap', '1️⃣'],
    ['Indic conjunct', 'क्‍ष']
  ])('does not split a %s grapheme at a word boundary', (_name, grapheme) => {
    const source = ` ${grapheme} `
    const start = 1
    const end = start + grapheme.length

    expect(nextDocumentWordBoundaryOffset(source, start)).toBe(end)
    expect(previousDocumentWordBoundaryOffset(source, end)).toBe(start)
  })

  test.each([
    ['hyphenated identifier', 'alpha-beta'],
    ['CJK run', '中文'],
    ['punctuation run', '?!']
  ])('preserves the source-local %s word class', (_name, token) => {
    const source = ` ${token} `
    const start = 1
    const end = start + token.length

    expect(nextDocumentWordBoundaryOffset(source, start)).toBe(end)
    expect(previousDocumentWordBoundaryOffset(source, end)).toBe(start)
  })

  test('skips surrounding whitespace before resolving the next word boundary', () => {
    const source = '  alpha  '

    expect(nextDocumentWordBoundaryOffset(source, 0)).toBe('  alpha'.length)
    expect(previousDocumentWordBoundaryOffset(source, source.length)).toBe(2)
  })
})
