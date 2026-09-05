import { describe, expect, test } from 'vitest'

import {
  createPdfpcNotesByPageIndex,
  parsePdfpcFileMetadata
} from '../../../../../packages/editor/src/presenter/pdfpc'

describe('PDFPC presenter metadata', () => {
  test('parses Touying physical pages and preserves notes by zero-based idx', () => {
    const metadata = parsePdfpcFileMetadata(JSON.stringify({
      pdfpcFormat: 2,
      disableMarkdown: false,
      duration: 30,
      noteFontSize: 18,
      pages: [
        { idx: 0, label: '1', overlay: 0, forcedOverlay: false },
        { idx: 1, label: '2', overlay: 0, note: 'First note' },
        { idx: 2, label: '2', overlay: 1, hidden: false, note: 'Overlay note' }
      ]
    }))

    expect(metadata).toEqual({
      pdfpcFormat: 2,
      disableMarkdown: false,
      duration: 30,
      noteFontSize: 18,
      pages: [
        { idx: 0, label: '1', overlay: 0, forcedOverlay: false },
        { idx: 1, label: '2', overlay: 0, note: 'First note' },
        { idx: 2, label: '2', overlay: 1, hidden: false, note: 'Overlay note' }
      ]
    })
    expect([...createPdfpcNotesByPageIndex(metadata)]).toEqual([
      [1, 'First note'],
      [2, 'Overlay note']
    ])
  })

  test('accepts query arrays and value wrappers while ignoring malformed pages', () => {
    const parsed = parsePdfpcFileMetadata([
      { unrelated: true },
      {
        value: {
          pages: [
            { idx: -1, note: 'negative' },
            { idx: 1.5, note: 'fractional' },
            { idx: '2', note: 'string index' },
            { idx: 3, label: 4, overlay: -1, note: 42 },
            { idx: 5, label: 6, note: 'valid' }
          ]
        }
      }
    ])

    expect(parsed).toEqual({
      pages: [
        { idx: 3, label: '4' },
        { idx: 5, label: '6', note: 'valid' }
      ]
    })
    expect([...createPdfpcNotesByPageIndex(parsed)]).toEqual([[5, 'valid']])
  })

  test('lets the last duplicate physical page note win like Touying exporter', () => {
    expect([...createPdfpcNotesByPageIndex({
      pages: [
        { idx: 4, note: 'old note' },
        { idx: 4, note: 'current note' }
      ]
    })]).toEqual([[4, 'current note']])
  })

  test('returns no notes for missing, invalid, or note-free metadata', () => {
    expect(parsePdfpcFileMetadata('{not json')).toBeNull()
    expect(parsePdfpcFileMetadata({ pages: 'invalid' })).toBeNull()
    expect([...createPdfpcNotesByPageIndex(null)]).toEqual([])
    expect([...createPdfpcNotesByPageIndex({ pages: [{ idx: 0 }] })]).toEqual([])
  })
})
