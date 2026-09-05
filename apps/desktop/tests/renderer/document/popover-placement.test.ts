import { describe, expect, test } from 'vitest'

import {
  createDocumentPopoverPlacement,
  intersectDocumentPopoverBoundaries
} from '../../../../../packages/editor/src/document/popover-placement'

describe('Document popover placement', () => {
  test('keeps an end-aligned popover inside the clipped slide viewport', () => {
    const placement = createDocumentPopoverPlacement({
      anchorRect: {
        left: 176,
        top: 420,
        right: 212,
        bottom: 444
      },
      boundaryRect: {
        left: 150,
        top: 18,
        right: 790,
        bottom: 680
      },
      popoverSize: {
        width: 264,
        height: 200
      },
      horizontalAlignment: 'end'
    })

    expect(placement).toEqual({
      left: 158,
      top: 451,
      width: 264,
      maxHeight: 221,
      placement: 'below'
    })
    expect(placement.left).toBeGreaterThanOrEqual(150 + 8)
  })

  test('flips above rather than clipping the menu at the lower edge', () => {
    const placement = createDocumentPopoverPlacement({
      anchorRect: {
        left: 620,
        top: 610,
        right: 656,
        bottom: 634
      },
      boundaryRect: {
        left: 150,
        top: 18,
        right: 790,
        bottom: 680
      },
      popoverSize: {
        width: 264,
        height: 238
      },
      horizontalAlignment: 'end'
    })

    expect(placement).toEqual({
      left: 392,
      top: 365,
      width: 264,
      maxHeight: 577,
      placement: 'above'
    })
  })

  test('clamps above placement when the anchor itself is below the slide', () => {
    expect(createDocumentPopoverPlacement({
      anchorRect: {
        left: 584,
        top: 881,
        right: 620,
        bottom: 905
      },
      boundaryRect: {
        left: 18,
        top: 202,
        right: 1024,
        bottom: 768
      },
      popoverSize: {
        width: 264,
        height: 194
      },
      horizontalAlignment: 'end'
    })).toEqual({
      left: 356,
      top: 566,
      width: 264,
      maxHeight: 550,
      placement: 'above'
    })
  })

  test('uses the intersection of the Document surface and slide clipping boundary', () => {
    expect(intersectDocumentPopoverBoundaries([
      {
        left: 120,
        top: 0,
        right: 920,
        bottom: 760
      },
      {
        left: 150,
        top: 18,
        right: 790,
        bottom: 680
      }
    ])).toEqual({
      left: 150,
      top: 18,
      right: 790,
      bottom: 680
    })
  })
})
