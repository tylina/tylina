import { describe, expect, test } from 'vitest'

import { createSymbolPalettePlacement } from '../../../../../packages/editor/src/symbols/placement'

describe('symbol palette placement', () => {
  test('places the palette below the editing caret when there is room', () => {
    expect(createSymbolPalettePlacement({
      anchorRect: { left: 180, top: 120, right: 182, bottom: 140 },
      paletteSize: { width: 400, height: 360 },
      viewportSize: { width: 900, height: 700 }
    })).toEqual({ left: 180, top: 148, placement: 'below' })
  })

  test('moves above the caret instead of covering it near the viewport bottom', () => {
    const placement = createSymbolPalettePlacement({
      anchorRect: { left: 620, top: 620, right: 622, bottom: 640 },
      paletteSize: { width: 400, height: 360 },
      viewportSize: { width: 900, height: 700 }
    })

    expect(placement).toEqual({ left: 488, top: 252, placement: 'above' })
    expect(placement.top + 360).toBeLessThanOrEqual(620 - 8)
  })
})
