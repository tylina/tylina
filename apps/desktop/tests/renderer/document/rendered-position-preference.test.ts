import { describe, expect, test } from 'vitest'

import {
  prioritizeRenderedPositionsForPoint,
  prioritizeRenderedSelectionBoxesForPoint
} from '../../../../../packages/editor/src/document/use-rendered-source-feedback'

const selectedRange = {
  filePath: '/project/main.typ',
  start: { path: '/project/main.typ', offset: 12, line: 1, column: 4 },
  end: { path: '/project/main.typ', offset: 12, line: 1, column: 4 }
}

describe('Document rendered position preference', () => {
  test('keeps every duplicate caret but makes the clicked occurrence primary', () => {
    const outlinePosition = { pageIndex: 0, x: 40, y: 80, height: 12, kind: 'text' as const }
    const headingStart = { pageIndex: 0, x: 60, y: 120, height: 18, kind: 'text' as const }
    const clickedHeading = { pageIndex: 0, x: 110, y: 120, height: 18, kind: 'text' as const }

    expect(prioritizeRenderedPositionsForPoint({
      positions: [outlinePosition, headingStart, clickedHeading],
      preference: {
        workspaceRootPath: '/project',
        filePath: '/project/main.typ',
        offset: 12,
        pageIndex: 0,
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

  test('collapses soft-wrap aliases without removing outline or subslide occurrences', () => {
    const outline = {
      pageIndex: 0,
      x: 40,
      y: 80,
      height: 12,
      kind: 'text' as const,
      occurrenceId: 0,
      caretAffinity: 'upstream' as const
    }
    const bodyLineEnd = {
      pageIndex: 2,
      x: 190,
      y: 120,
      height: 18,
      kind: 'text' as const,
      occurrenceId: 0,
      caretAffinity: 'upstream' as const
    }
    const bodyLineStart = {
      pageIndex: 2,
      x: 50,
      y: 142,
      height: 18,
      kind: 'text' as const,
      occurrenceId: 0,
      caretAffinity: 'downstream' as const
    }

    expect(prioritizeRenderedPositionsForPoint({
      positions: [outline, bodyLineEnd, bodyLineStart],
      preference: {
        workspaceRootPath: '/project',
        filePath: '/project/main.typ',
        offset: 12,
        pageIndex: 2,
        pagePoint: { x: 50, y: 133 },
        renderGeneration: 7,
        sourceRevision: 4
      },
      selectedRange,
      workspaceRootPath: '/project',
      renderGeneration: 7,
      sourceRevision: 4
    })).toEqual([bodyLineStart, outline])
  })

  test('defaults an unowned soft-wrap caret to the downstream visual row', () => {
    const lineEnd = {
      pageIndex: 0,
      x: 190,
      y: 120,
      height: 18,
      kind: 'text' as const,
      occurrenceId: 0,
      caretAffinity: 'upstream' as const
    }
    const lineStart = {
      ...lineEnd,
      x: 50,
      y: 142,
      caretAffinity: 'downstream' as const
    }

    expect(prioritizeRenderedPositionsForPoint({
      positions: [lineEnd, lineStart],
      preference: null,
      selectedRange,
      workspaceRootPath: '/project',
      renderGeneration: 7,
      sourceRevision: 4
    })).toEqual([lineStart])
  })

  test('uses compiled box centers when a tall body heading competes with an outline', () => {
    const outline = { pageIndex: 0, x: 50, y: 100, height: 10, kind: 'text' as const }
    const body = { pageIndex: 0, x: 50, y: 120, height: 40, kind: 'text' as const }

    expect(prioritizeRenderedPositionsForPoint({
      positions: [outline, body],
      preference: {
        workspaceRootPath: '/project',
        filePath: '/project/main.typ',
        offset: 12,
        pageIndex: 0,
        pagePoint: { x: 50, y: 101 },
        renderGeneration: 7,
        sourceRevision: 4
      },
      selectedRange,
      workspaceRootPath: '/project',
      renderGeneration: 7,
      sourceRevision: 4
    })).toEqual([body, outline])
  })

  test('keeps a tall body heading selection primary on the same page as its outline', () => {
    const outline = { pageIndex: 0, x: 30, y: 100, width: 90, height: 10 }
    const body = { pageIndex: 0, x: 30, y: 120, width: 90, height: 40 }

    expect(prioritizeRenderedSelectionBoxesForPoint({
      boxes: [outline, body],
      preference: {
        workspaceRootPath: '/project',
        filePath: '/project/main.typ',
        offset: 12,
        pageIndex: 0,
        pagePoint: { x: 75, y: 101 },
        renderGeneration: 7,
        sourceRevision: 4
      },
      selectedRange: {
        ...selectedRange,
        start: { ...selectedRange.start, offset: 10 },
        end: { ...selectedRange.end, offset: 18 }
      },
      workspaceRootPath: '/project'
    })).toEqual([body, outline])
  })

  test('keeps every duplicate selection box but makes the clicked page occurrence primary', () => {
    const outlineBox = { pageIndex: 0, x: 30, y: 60, width: 90, height: 12 }
    const bodyBox = { pageIndex: 1, x: 50, y: 80, width: 120, height: 20 }

    expect(prioritizeRenderedSelectionBoxesForPoint({
      boxes: [outlineBox, bodyBox],
      preference: {
        workspaceRootPath: '/project',
        filePath: '/project/main.typ',
        offset: 14,
        pageIndex: 1,
        pagePoint: { x: 90, y: 90 },
        renderGeneration: 7,
        sourceRevision: 4
      },
      selectedRange: {
        ...selectedRange,
        start: { ...selectedRange.start, offset: 10 },
        end: { ...selectedRange.end, offset: 18 }
      },
      workspaceRootPath: '/project'
    })).toEqual([bodyBox, outlineBox])
  })
})
