import { describe, expect, test } from 'vitest'

import {
  createPdfpcNotesByPageIndex,
  parsePdfpcFileMetadata
} from '../../../../../packages/editor/src/presenter/pdfpc'

describe('PDFPC presenter metadata', () => {
  test('parses Touying physical pages and preserves notes by zero-based idx', () => {
    const metadata = parsePdfpcFileMetadata({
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

  test.each([null, '{not json', { pages: 'invalid' }, { pages: [null] },
    ...[-1, 1.5, '2', Number.MAX_SAFE_INTEGER + 1].map((idx) => ({ pages: [{ idx, note: 'invalid' }] })),
    { pages: [{ idx: 0, note: 42 }] }
  ])('rejects invalid PDFPC metadata rather than silently dropping notes: %j', (value) => {
    expect(() => parsePdfpcFileMetadata(value)).toThrow(/Speaker notes/)
  })

  test('lets the last duplicate physical page note win like Touying exporter', () => {
    expect([...createPdfpcNotesByPageIndex({
      pages: [
        { idx: 4, note: 'old note' },
        { idx: 4, note: 'current note' }
      ]
    })]).toEqual([[4, 'current note']])
  })

  test('returns no notes for valid empty or note-free metadata', () => {
    expect([...createPdfpcNotesByPageIndex(parsePdfpcFileMetadata({ pages: [] }))]).toEqual([])
    expect([...createPdfpcNotesByPageIndex({ pages: [{ idx: 0 }] })]).toEqual([])
  })
})
