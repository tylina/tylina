import { describe, expect, test } from 'vitest'

import {
  createDocumentScrollAdjustment,
  createDocumentScrollTargetFromClientRects
} from '../../../src/renderer/src/document/scroll'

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

  test('centers a Source caret even when it was already visible', () => {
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
      marginPx: 32,
      alignment: 'center'
    })

    expect(adjustment).toEqual({
      scrollLeft: 0,
      scrollTop: 14
    })
  })

  test('does not horizontally scroll the document to reveal a wide or right-edge target', () => {
    const adjustment = createDocumentScrollAdjustment({
      viewport: {
        scrollLeft: 0,
        scrollTop: 100,
        clientWidth: 640,
        clientHeight: 360
      },
      target: {
        left: 720,
        top: 180,
        width: 260,
        height: 28
      },
      marginPx: 32
    })

    expect(adjustment).toBeNull()
  })

  test('resets accidental horizontal document scroll without changing visible vertical position', () => {
    const adjustment = createDocumentScrollAdjustment({
      viewport: {
        scrollLeft: 128,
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

    expect(adjustment).toEqual({
      scrollLeft: 0,
      scrollTop: 100
    })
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
})
