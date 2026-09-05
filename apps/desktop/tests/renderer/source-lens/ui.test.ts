import { describe, expect, test } from 'vitest'

import {
  createSourceLensEditorLayout,
  createSourceLensResizedFrame,
  createSourceLensResizedSize,
  createSourceLensEditorSizing,
  createSourceLensEditorViewportHeight
} from '../../../../../packages/editor/src/source-lens/layout'

describe('source lens editor layout', () => {
  test('prefers placing the lens below the selected document range', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 800 },
      pageSize: { width: 320, height: 400 },
      anchorBox: { pageIndex: 0, x: 120, y: 220, width: 80, height: 20 },
      lensSize: { width: 260, height: 72 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('below')
    expect(layout.topPx).toBe(448)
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

  test('places a lower lens below every selected document box instead of only the anchor box', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 260 },
      pageSize: { width: 640, height: 260 },
      anchorBox: { pageIndex: 0, x: 120, y: 120, width: 80, height: 20 },
      avoidanceBoxes: [
        { pageIndex: 0, x: 120, y: 120, width: 80, height: 20 },
        { pageIndex: 0, x: 120, y: 180, width: 160, height: 20 }
      ],
      lensSize: { width: 260, height: 56 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('below')
    expect(layout.topPx).toBe(188)
    expect(layout.maxHeightPx).toBe(64)
  })

  test('keeps a tall lens below when the lower visible band can contain a scrollable lens', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 420 },
      pageSize: { width: 640, height: 420 },
      anchorBox: { pageIndex: 0, x: 120, y: 260, width: 80, height: 20 },
      lensSize: { width: 260, height: 360 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('below')
    expect(layout.topPx).toBe(268)
    expect(layout.maxHeightPx).toBe(144)
  })

  test('uses the document viewport below the current page instead of clamping to the page', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 420 },
      documentViewportRect: { x: 0, y: 0, width: 640, height: 720 },
      pageSize: { width: 640, height: 420 },
      anchorBox: { pageIndex: 0, x: 120, y: 400, width: 80, height: 20 },
      lensSize: { width: 260, height: 180 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('below')
    expect(layout.topPx).toBe(408)
    expect(layout.maxHeightPx).toBe(304)
  })

  test('places a lower lens below visible selection boxes that extend past the anchor page', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 420 },
      documentViewportRect: { x: 0, y: 0, width: 640, height: 840 },
      pageSize: { width: 640, height: 420 },
      anchorBox: { pageIndex: 0, x: 120, y: 400, width: 80, height: 20 },
      avoidanceBoxes: [
        { pageIndex: 0, x: 120, y: 400, width: 80, height: 20 },
        { pageIndex: 1, x: 120, y: 500, width: 160, height: 20 }
      ],
      lensSize: { width: 260, height: 180 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('below')
    expect(layout.topPx).toBe(508)
    expect(layout.maxHeightPx).toBe(324)
  })

  test('ignores selection boxes outside the current document viewport when placing the lens', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 640, height: 420 },
      documentViewportRect: { x: 0, y: 0, width: 640, height: 520 },
      pageSize: { width: 640, height: 420 },
      anchorBox: { pageIndex: 0, x: 120, y: 360, width: 80, height: 20 },
      avoidanceBoxes: [
        { pageIndex: 0, x: 120, y: 360, width: 80, height: 20 },
        { pageIndex: 3, x: 120, y: 920, width: 160, height: 20 }
      ],
      lensSize: { width: 260, height: 80 },
      marginPx: 8,
      gapPx: 8
    })

    expect(layout.verticalPlacement).toBe('below')
    expect(layout.topPx).toBe(368)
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

  test('clamps a wide lens horizontally to the visible document viewport', () => {
    const layout = createSourceLensEditorLayout({
      pageRect: { width: 920, height: 800 },
      documentViewportRect: { x: 0, y: 0, width: 520, height: 620 },
      pageSize: { width: 920, height: 800 },
      anchorBox: { pageIndex: 0, x: 480, y: 260, width: 32, height: 20 },
      lensSize: { width: 420, height: 80 },
      actionRailSize: { width: 47, height: 53 },
      marginPx: 8,
      gapPx: 8,
      actionGapPx: 6
    })

    expect(layout.leftPx).toBe(39)
    expect(layout.leftPx + layout.widthPx + 6 + 47).toBeLessThanOrEqual(520 - 8)
  })

  test('allows taller multi-line Monaco lenses without making single-line lenses block-sized', () => {
    expect(
      createSourceLensEditorSizing({
        value: 'let x = 1'
      })
    ).toEqual({
      rowCount: 1,
      widthCh: 12,
      size: 'inline'
    })

    expect(
      createSourceLensEditorSizing({
        value: Array.from({ length: 18 }, (_, index) => `line ${index}`).join('\n')
      })
    ).toMatchObject({
      rowCount: 18,
      size: 'block'
    })

    expect(createSourceLensEditorViewportHeight(1)).toBe(26)
    expect(createSourceLensEditorViewportHeight(2)).toBe(44)
  })

  test('estimates soft-wrapped long source lens lines as multiple visible rows', () => {
    const sizing = createSourceLensEditorSizing({
      value: 'let very-long-source-lens-line = "' + 'x'.repeat(120) + '"'
    })

    expect(sizing.rowCount).toBeGreaterThan(1)
    expect(sizing.size).toBe('block')
  })

  test.each([
    ['west', -40, 90, 280, 80],
    ['east', 40, 90, 280, 80],
    ['north', 90, -30, 240, 110],
    ['south', 90, 30, 240, 110]
  ] as const)(
    'resizes only the axis controlled by the %s edge',
    (edge, deltaX, deltaY, widthPx, editorHeightPx) => {
    expect(createSourceLensResizedSize({
      edge,
      startWidthPx: 240,
      startEditorHeightPx: 80,
      deltaX,
      deltaY,
      maxWidthPx: 500,
      maxEditorHeightPx: 300
    })).toEqual({ widthPx, editorHeightPx })
    }
  )

  test('clamps a horizontal edge resize without changing the editor height', () => {
    expect(createSourceLensResizedSize({
      edge: 'east',
      startWidthPx: 240,
      startEditorHeightPx: 80,
      deltaX: 1000,
      deltaY: 1000,
      maxWidthPx: 420,
      maxEditorHeightPx: 260
    })).toEqual({
      widthPx: 420,
      editorHeightPx: 80
    })
  })

  test.each([
    ['west', -40, 90, 100, 100, 280, 80],
    ['east', 40, 90, 140, 100, 280, 80],
    ['north', 90, -30, 140, 70, 240, 110],
    ['south', 90, 30, 140, 100, 240, 110]
  ] as const)(
    'keeps the opposite edge fixed while resizing from %s',
    (edge, deltaX, deltaY, expectedLeft, expectedTop, widthPx, editorHeightPx) => {
      const frame = createSourceLensResizedFrame({
        edge,
        startFrame: {
          leftPx: 140,
          topPx: 100,
          widthPx: 240,
          editorHeightPx: 80
        },
        deltaX,
        deltaY,
        bounds: {
          leftPx: 20,
          topPx: 20,
          rightPx: 600,
          bottomPx: 500
        },
        nonEditorHeightPx: 20
      })

      expect(frame).toEqual({
        leftPx: expectedLeft,
        topPx: expectedTop,
        widthPx,
        editorHeightPx
      })
      if (edge === 'west') {
        expect(frame.leftPx + frame.widthPx).toBe(380)
      }
      if (edge === 'north') {
        expect(frame.topPx + frame.editorHeightPx).toBe(180)
      }
    }
  )

  test('clamps independent north and west resizes to the visible viewport', () => {
    const startFrame = {
      leftPx: 140,
      topPx: 100,
      widthPx: 240,
      editorHeightPx: 80
    }
    const bounds = {
      leftPx: 20,
      topPx: 30,
      rightPx: 600,
      bottomPx: 500
    }
    const west = createSourceLensResizedFrame({
      edge: 'west',
      startFrame,
      deltaX: -1000,
      deltaY: -1000,
      bounds,
      nonEditorHeightPx: 20
    })
    const north = createSourceLensResizedFrame({
      edge: 'north',
      startFrame: {
        leftPx: 140,
        topPx: 100,
        widthPx: 240,
        editorHeightPx: 80
      },
      deltaX: -1000,
      deltaY: -1000,
      bounds,
      nonEditorHeightPx: 20
    })

    expect(west).toEqual({
      leftPx: 20,
      topPx: 100,
      widthPx: 360,
      editorHeightPx: 80
    })
    expect(north).toEqual({
      leftPx: 140,
      topPx: 30,
      widthPx: 240,
      editorHeightPx: 150
    })
  })
})
