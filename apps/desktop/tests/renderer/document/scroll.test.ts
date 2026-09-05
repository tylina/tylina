// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import {
  createDocumentScrollAdjustment,
  createDocumentScrollTargetFromClientRects,
  doesDocumentScrollTargetIntersectViewport,
  queryDocumentScrollTargetRects
} from '../../../../../packages/editor/src/document/scroll'

describe('document scroll visibility', () => {
  test('does not reveal the page-top measurement position of an unlaid-out Source Lens', () => {
    const documentSurface = document.createElement('section')
    const sourceLens = document.createElement('form')
    const selectionBox = document.createElement('div')
    const measurementRect = DOMRect.fromRect({ x: 24, y: -920, width: 180, height: 32 })
    const selectionRect = DOMRect.fromRect({ x: 80, y: 120, width: 42, height: 20 })

    sourceLens.dataset.testid = 'source-lens'
    sourceLens.dataset.sourceLensMeasured = 'false'
    sourceLens.getBoundingClientRect = () => measurementRect
    selectionBox.dataset.testid = 'source-selection-box'
    selectionBox.getBoundingClientRect = () => selectionRect
    documentSurface.append(sourceLens, selectionBox)

    expect(queryDocumentScrollTargetRects(documentSurface)).toEqual([selectionRect])
  })

  test('uses a laid-out Source Lens as the active scroll target', () => {
    const documentSurface = document.createElement('section')
    const sourceLens = document.createElement('form')
    const selectionBox = document.createElement('div')
    const lensRect = DOMRect.fromRect({ x: 24, y: 88, width: 180, height: 32 })

    sourceLens.dataset.testid = 'source-lens'
    sourceLens.dataset.sourceLensMeasured = 'true'
    sourceLens.getBoundingClientRect = () => lensRect
    selectionBox.dataset.testid = 'source-selection-box'
    selectionBox.getBoundingClientRect = () =>
      DOMRect.fromRect({ x: 80, y: 120, width: 42, height: 20 })
    documentSurface.append(sourceLens, selectionBox)

    expect(queryDocumentScrollTargetRects(documentSurface)).toEqual([lensRect])
  })

  test('scrolls to the primary caret without combining duplicate rendered occurrences', () => {
    const documentSurface = document.createElement('section')
    const outlineCaret = document.createElement('span')
    const bodyCaret = document.createElement('span')
    const outlineRect = DOMRect.fromRect({ x: 80, y: 120, width: 2, height: 16 })
    const bodyRect = DOMRect.fromRect({ x: 90, y: 1920, width: 2, height: 22 })

    outlineCaret.dataset.testid = 'source-caret'
    outlineCaret.dataset.primary = 'false'
    outlineCaret.getBoundingClientRect = () => outlineRect
    bodyCaret.dataset.testid = 'source-caret'
    bodyCaret.dataset.primary = 'true'
    bodyCaret.getBoundingClientRect = () => bodyRect
    documentSurface.append(outlineCaret, bodyCaret)

    expect(queryDocumentScrollTargetRects(documentSurface)).toEqual([bodyRect])
  })

  test('scrolls to the primary selection without combining its outline occurrence', () => {
    const documentSurface = document.createElement('section')
    const outlineSelection = document.createElement('span')
    const bodySelection = document.createElement('span')
    const outlineRect = DOMRect.fromRect({ x: 80, y: 120, width: 80, height: 16 })
    const bodyRect = DOMRect.fromRect({ x: 90, y: 1920, width: 160, height: 22 })

    outlineSelection.dataset.testid = 'source-selection-box'
    outlineSelection.dataset.primary = 'false'
    outlineSelection.getBoundingClientRect = () => outlineRect
    bodySelection.dataset.testid = 'source-selection-box'
    bodySelection.dataset.primary = 'true'
    bodySelection.getBoundingClientRect = () => bodyRect
    documentSurface.append(outlineSelection, bodySelection)

    expect(queryDocumentScrollTargetRects(documentSurface)).toEqual([bodyRect])
  })

  test('prioritizes the active external edit over the previous caret and selection', () => {
    const documentSurface = document.createElement('section')
    const externalEdit = document.createElement('span')
    const caret = document.createElement('span')
    const externalRect = DOMRect.fromRect({ x: 90, y: 1220, width: 240, height: 28 })

    externalEdit.dataset.testid = 'external-edit-transition-box'
    externalEdit.getBoundingClientRect = () => externalRect
    caret.dataset.testid = 'source-caret'
    caret.dataset.primary = 'true'
    caret.getBoundingClientRect = () =>
      DOMRect.fromRect({ x: 80, y: 120, width: 2, height: 18 })
    documentSurface.append(externalEdit, caret)

    expect(queryDocumentScrollTargetRects(documentSurface)).toEqual([externalRect])
  })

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

  test('treats a partially visible external target as already in view', () => {
    const viewport = {
      scrollLeft: 0,
      scrollTop: 100,
      clientWidth: 640,
      clientHeight: 360
    }

    expect(doesDocumentScrollTargetIntersectViewport({
      viewport,
      target: {
        left: 80,
        top: 448,
        width: 180,
        height: 28
      }
    })).toBe(true)
    expect(doesDocumentScrollTargetIntersectViewport({
      viewport,
      target: {
        left: 80,
        top: 480,
        width: 180,
        height: 28
      }
    })).toBe(false)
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
