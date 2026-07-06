import { describe, expect, test } from 'vitest'

import {
  createSourceLensEditorLayout,
  createSourceLensEditorSizing
} from './source-lens-layout'

describe('source lens editor layout', () => {
  test('prefers placing the lens above the selected document range', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 800 },
      pageSize: { width: 320, height: 400 },
      anchorBox: { pageIndex: 0, x: 120, y: 220, width: 80, height: 20 },
      lensSize: { width: 260, height: 72 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('above')
    expect(layout.topPx).toBe(320)
  })

  test('uses the lower side when the selected range is too close to the top edge', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 800 },
      pageSize: { width: 320, height: 400 },
      anchorBox: { pageIndex: 0, x: 120, y: 34, width: 80, height: 20 },
      lensSize: { width: 260, height: 72 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('below')
    expect(layout.topPx).toBe(76)
  })

  test('keeps a lower lens below the selected range instead of covering it', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 240 },
      pageSize: { width: 640, height: 240 },
      anchorBox: { pageIndex: 0, x: 120, y: 42, width: 80, height: 20 },
      lensSize: { width: 260, height: 96 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('below')
    expect(layout.topPx).toBeGreaterThanOrEqual(42 + 8)
  })

  test('keeps an upper lens above the selected range instead of covering it', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 240 },
      pageSize: { width: 640, height: 240 },
      anchorBox: { pageIndex: 0, x: 120, y: 218, width: 80, height: 20 },
      lensSize: { width: 260, height: 96 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('above')
    expect(layout.topPx + 96).toBeLessThanOrEqual(198 - 8)
  })

  test('chooses the side with less selection overlap when neither side fully fits', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 150 },
      pageSize: { width: 640, height: 150 },
      anchorBox: { pageIndex: 0, x: 120, y: 120, width: 80, height: 20 },
      lensSize: { width: 260, height: 100 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('above')
  })

  test('clamps width and x position to the document viewport instead of overflowing', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 360, height: 600 },
      pageSize: { width: 360, height: 600 },
      anchorBox: { pageIndex: 0, x: 340, y: 240, width: 18, height: 20 },
      lensSize: { width: 520, height: 80 },
      actionRailSize: { width: 47, height: 53 },
      marginPx: 8,
      gapPx: 8,
      actionGapPx: 6
    })

    expect(layout.leftPx).toBe(8)
    expect(layout.widthPx).toBe(291)
    expect(layout.maxWidthPx).toBe(291)
    expect(layout.leftPx + layout.widthPx + 6 + 47).toBeLessThanOrEqual(360 - 8)
  })

  test('clamps the lens to the visible document viewport instead of the full page', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 1800 },
      documentViewportRect: { x: 0, y: 600, width: 640, height: 420 },
      pageSize: { width: 640, height: 1800 },
      anchorBox: { pageIndex: 0, x: 220, y: 1040, width: 120, height: 20 },
      lensSize: { width: 260, height: 72 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('above')
    expect(layout.topPx).toBeLessThanOrEqual(1020 - 8 - 72)
    expect(layout.topPx).toBeGreaterThanOrEqual(608)
  })

  test('allows taller multi-line Monaco lenses without making single-line lenses block-sized', () => {
    expect(
      createSourceLensEditorSizing({
        value: 'let x = 1',
        compileError: null
      })
    ).toEqual({
      rowCount: 1,
      widthCh: 12,
      size: 'inline'
    })

    expect(
      createSourceLensEditorSizing({
        value: Array.from({ length: 18 }, (_, index) => `line ${index}`).join('\n'),
        compileError: null
      })
    ).toMatchObject({
      rowCount: 14,
      size: 'block'
    })
  })
})
