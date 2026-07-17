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
        workspaceRootPath: '/project',
        filePath: '/project/main.typ',
        offset: 12,
        pageIndex: 2,
        pagePoint: { x: 112, y: 130 },
        renderGeneration: 7,
        sourceRevision: 4
      },
      selectedRange,
      workspaceRootPath: '/project',
      renderGeneration: 7,
      sourceRevision: 4
    })).toEqual([clickedHeading, headingStart, outlinePosition])
  })

  test('retains the physical occurrence across edits but not across workspace or file boundaries', () => {
    const positions = [
      { pageIndex: 0, x: 40, y: 80, height: 12, kind: 'text' as const },
      { pageIndex: 2, x: 110, y: 120, height: 18, kind: 'text' as const }
    ]
    const preference = {
      workspaceRootPath: '/project',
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
      workspaceRootPath: '/project',
      renderGeneration: 8,
      sourceRevision: 5
    })).toEqual([positions[1], positions[0]])
    expect(prioritizeRenderedPositionsForPoint({
      positions,
      preference,
      selectedRange,
      workspaceRootPath: '/another-project',
      renderGeneration: 8,
      sourceRevision: 4
    })).toBe(positions)
  })
})
