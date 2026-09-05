import { describe, expect, test } from 'vitest'

import { createQuickInsertPlacement } from '../../../../../packages/editor/src/quick-insert/placement'

describe('Quick Insert placement', () => {
  test('places a content-sized popover below the caret when it fits', () => {
    expect(createQuickInsertPlacement({
      anchorRect: { left: 200, right: 202, top: 120, bottom: 138 },
      popoverSize: { width: 280, height: 240 },
      viewportSize: { width: 900, height: 700 }
    })).toEqual({
      left: 200,
      top: 146,
      width: 280,
      height: 240,
      placement: 'below'
    })
  })

  test('flips above and constrains height without covering the caret line', () => {
    const placement = createQuickInsertPlacement({
      anchorRect: { left: 760, right: 762, top: 560, bottom: 578 },
      popoverSize: { width: 280, height: 600 },
      viewportSize: { width: 900, height: 700 }
    })

    expect(placement).toEqual({
      left: 608,
      top: 32,
      width: 280,
      height: 520,
      placement: 'above'
    })
    expect(placement.top + placement.height).toBe(560 - 8)
  })

  test('locks the session size while keeping a narrow viewport margin', () => {
    expect(createQuickInsertPlacement({
      anchorRect: { left: 30, right: 32, top: 40, bottom: 58 },
      popoverSize: { width: 280, height: 320 },
      viewportSize: { width: 240, height: 500 }
    })).toMatchObject({
      left: 12,
      width: 216,
      height: 320
    })
  })
})
