import { describe, expect, test } from 'vitest'

import {
  advanceDocumentPreviewZoomWheel,
  captureDocumentPreviewZoomAnchor,
  computeSlidesPreviewZoomSize,
  createDocumentPreviewZoomWheelState,
  nextDocumentPreviewZoomRatio,
  normalizeDocumentPreviewZoomWheelDelta,
  restoreDocumentPreviewZoomAnchor,
  shouldHandleDocumentPreviewZoomWheel
} from '../../../../../packages/editor/src/document/document-preview-zoom'

describe('Document preview zoom', () => {
  test('uses the same kind of discrete zoom ladder as the Tinymist preview', () => {
    expect(nextDocumentPreviewZoomRatio(1, -1)).toBe(1.1)
    expect(nextDocumentPreviewZoomRatio(1.1, -120)).toBe(1.3)
    expect(nextDocumentPreviewZoomRatio(1.3, 1)).toBe(1.1)
    expect(nextDocumentPreviewZoomRatio(0.1, 120)).toBe(0.1)
    expect(nextDocumentPreviewZoomRatio(10, -120)).toBe(10)
  })

  test('owns pinch and modified wheel input but leaves ordinary scrolling alone', () => {
    expect(shouldHandleDocumentPreviewZoomWheel({
      ctrlKey: true,
      metaKey: false,
      deltaY: -4
    })).toBe(true)
    expect(shouldHandleDocumentPreviewZoomWheel({
      ctrlKey: false,
      metaKey: true,
      deltaY: 80
    })).toBe(true)
    expect(shouldHandleDocumentPreviewZoomWheel({
      ctrlKey: false,
      metaKey: false,
      deltaY: 80
    })).toBe(false)
    expect(shouldHandleDocumentPreviewZoomWheel({
      ctrlKey: true,
      metaKey: false,
      deltaY: 0
    })).toBe(false)
  })

  test('matches Tinymist by accumulating small wheel deltas before one zoom step', () => {
    let state = createDocumentPreviewZoomWheelState()
    for (const deltaY of [-7, -7, -5]) {
      const result = advanceDocumentPreviewZoomWheel(state, deltaY)
      expect(result.action).toBeNull()
      state = result.state
    }
    const threshold = advanceDocumentPreviewZoomWheel(state, -1)
    expect(threshold).toEqual({
      action: 'zoom-in',
      state: { accumulatedDelta: 0 }
    })

    const partial = advanceDocumentPreviewZoomWheel(threshold.state, 12)
    const cancelled = advanceDocumentPreviewZoomWheel(partial.state, -5)
    expect(cancelled).toEqual({
      action: null,
      state: { accumulatedDelta: 7 }
    })
  })

  test('normalizes line and page deltas before applying the Tinymist threshold', () => {
    expect(normalizeDocumentPreviewZoomWheelDelta({
      deltaMode: 0,
      deltaY: 3,
      viewportHeight: 600
    })).toBe(3)
    expect(normalizeDocumentPreviewZoomWheelDelta({
      deltaMode: 1,
      deltaY: 1,
      viewportHeight: 600
    })).toBe(20)
    expect(normalizeDocumentPreviewZoomWheelDelta({
      deltaMode: 2,
      deltaY: -1,
      viewportHeight: 600
    })).toBe(-600)
  })

  test('restores the document point below the pointer after a layout zoom', () => {
    const anchor = captureDocumentPreviewZoomAnchor({
      clientPoint: { x: 220, y: 270 },
      stackRect: rect({ left: 120, top: 70, width: 400, height: 800 }),
      viewportRect: rect({ left: 100, top: 50, width: 500, height: 500 })
    })

    expect(anchor).toEqual({
      normalizedX: 0.25,
      normalizedY: 0.25,
      viewportX: 120,
      viewportY: 220
    })
    expect(restoreDocumentPreviewZoomAnchor({
      anchor,
      currentScroll: { left: 40, top: 80 },
      stackRect: rect({ left: 90, top: 20, width: 800, height: 1_600 }),
      viewportRect: rect({ left: 100, top: 50, width: 500, height: 500 })
    })).toEqual({ left: 110, top: 230 })
  })

  test('fits a slide inside the padded stage before applying zoom', () => {
    const size = computeSlidesPreviewZoomSize({
      aspectRatio: 16 / 9,
      viewportSize: { width: 1_000, height: 700 },
      padding: { left: 18, right: 18, top: 18, bottom: 8 },
      zoomRatio: 1.3
    })
    expect(size?.width).toBeCloseTo(1_253.2)
    expect(size?.height).toBeCloseTo(704.925)
  })
})

function rect({
  left,
  top,
  width,
  height
}: {
  left: number
  top: number
  width: number
  height: number
}): DOMRect {
  return {
    bottom: top + height,
    height,
    left,
    right: left + width,
    top,
    width,
    x: left,
    y: top,
    toJSON: () => ({})
  }
}
