import { describe, expect, test } from 'vitest'

import {
  createDocumentScrollAdjustment,
  createDocumentScrollTargetFromClientRects,
  selectDocumentScrollTargetRects
} from './document-scroll'

describe('document scroll visibility', () => {
  test('scrolls only far enough to reveal a caret below the visible viewport', () => {
    const adjustment = createDocumentScrollAdjustment({
      viewport: {
        scrollLeft: 0,
        scrollTop: 100,
        clientWidth: 640,
        clientHeight: 360
      },
      target: {
        left: 80,
        top: 520,
        width: 2,
        height: 28
      },
      marginPx: 32
    })

    expect(adjustment).toEqual({
      scrollLeft: 0,
      scrollTop: 220
    })
  })

  test('keeps the viewport stable when the target is already comfortably visible', () => {
    const adjustment = createDocumentScrollAdjustment({
      viewport: {
        scrollLeft: 0,
        scrollTop: 100,
        clientWidth: 640,
        clientHeight: 360
      },
      target: {
        left: 80,
        top: 180,
        width: 2,
        height: 28
      },
      marginPx: 32
    })

    expect(adjustment).toBeNull()
  })

  test('converts overlay client rects into scroll content coordinates', () => {
    const target = createDocumentScrollTargetFromClientRects({
      viewport: {
        scrollLeft: 14,
        scrollTop: 80,
        clientWidth: 640,
        clientHeight: 360
      },
      viewportRect: {
        left: 20,
        top: 30,
        right: 660,
        bottom: 390
      },
      targetRects: [
        {
          left: 120,
          top: 450,
          right: 122,
          bottom: 478
        }
      ]
    })

    expect(target).toEqual({
      left: 114,
      top: 500,
      width: 2,
      height: 28
    })
  })

  test('reveals only the primary caret instead of unioning every rendered caret', () => {
    const firstCaret = createRect({ top: 420, bottom: 438 })
    const repeatedCaretNearPageTop = createRect({ top: 90, bottom: 108 })

    expect(
      selectDocumentScrollTargetRects({
        sourceLensRects: [],
        caretRects: [firstCaret, repeatedCaretNearPageTop],
        selectionRects: []
      })
    ).toEqual([firstCaret])
  })

  test('uses selection feedback only when there is no lens or caret target', () => {
    const selection = createRect({ top: 320, bottom: 356 })

    expect(
      selectDocumentScrollTargetRects({
        sourceLensRects: [],
        caretRects: [],
        selectionRects: [selection]
      })
    ).toEqual([selection])
  })
})

function createRect({ top, bottom }: { top: number; bottom: number }): DOMRect {
  return {
    left: 80,
    right: 82,
    top,
    bottom,
    width: 2,
    height: bottom - top,
    x: 80,
    y: top,
    toJSON: () => ({})
  }
}
