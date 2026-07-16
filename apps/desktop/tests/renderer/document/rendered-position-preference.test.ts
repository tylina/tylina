import { describe, expect, test } from 'vitest'

import { prioritizeRenderedPositionsForPoint } from '../../../src/renderer/src/document/use-rendered-source-feedback'

const selectedRange = {
  filePath: '/project/main.typ',
  start: { path: '/project/main.typ', offset: 12, line: 1, column: 4 },
  end: { path: '/project/main.typ', offset: 12, line: 1, column: 4 }
}

describe('Document rendered position preference', () => {
  test('keeps every duplicate caret but makes the clicked occurrence primary', () => {
    const outlinePosition = { pageIndex: 0, x: 40, y: 80, height: 12, kind: 'text' as const }
    const headingStart = { pageIndex: 2, x: 60, y: 120, height: 18, kind: 'text' as const }
    const clickedHeading = { pageIndex: 2, x: 110, y: 120, height: 18, kind: 'text' as const }

    expect(prioritizeRenderedPositionsForPoint({
      positions: [outlinePosition, headingStart, clickedHeading],
      preference: {
        filePath: '/project/main.typ',
        offset: 12,
        pageIndex: 2,
        pagePoint: { x: 112, y: 130 },
        renderGeneration: 7,
        sourceRevision: 4
      },
      selectedRange,
      renderGeneration: 7,
      sourceRevision: 4
    })).toEqual([clickedHeading, headingStart, outlinePosition])
  })

  test('does not reuse a pointer preference for another source or artifact', () => {
    const positions = [
      { pageIndex: 0, x: 40, y: 80, height: 12, kind: 'text' as const },
      { pageIndex: 2, x: 110, y: 120, height: 18, kind: 'text' as const }
    ]
    const preference = {
      filePath: '/project/main.typ',
      offset: 12,
      pageIndex: 2,
      pagePoint: { x: 112, y: 130 },
      renderGeneration: 7,
      sourceRevision: 4
    }

    expect(prioritizeRenderedPositionsForPoint({
      positions,
      preference,
      selectedRange: {
        ...selectedRange,
        start: { ...selectedRange.start, offset: 13 },
        end: { ...selectedRange.end, offset: 13 }
      },
      renderGeneration: 7,
      sourceRevision: 4
    })).toBe(positions)
    expect(prioritizeRenderedPositionsForPoint({
      positions,
      preference,
      selectedRange,
      renderGeneration: 8,
      sourceRevision: 4
    })).toBe(positions)
  })
})
