import { describe, expect, test } from 'vitest'

import {
  countSourceLines,
  createDocumentStatistics
} from '../../../../../packages/editor/src/statistics/model'

describe('document statistics', () => {
  test('combines canonical source lines with Tinymist compiled-document metrics', () => {
    expect(createDocumentStatistics({
      source: '= 标题\n\nHello world',
      compileStatus: {
        status: 'compileSuccess',
        path: '/workspace/main.typ',
        pageCount: 1,
        wordsCount: { words: 4, chars: 13, spaces: 2, cjkChars: 2 }
      },
      sessionStartedAt: 1_000,
      now: 91_000
    })).toEqual({
      sessionDurationMs: 90_000,
      sourceLines: 3,
      pages: 1,
      words: 4,
      characters: 13,
      cjkCharacters: 2
    })
  })

  test('counts empty and mixed-newline source without parsing Typst structure', () => {
    expect(countSourceLines('')).toBe(1)
    expect(countSourceLines('a\r\nb\rc\n')).toBe(4)
  })
})
