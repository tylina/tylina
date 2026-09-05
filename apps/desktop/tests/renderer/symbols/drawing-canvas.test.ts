import { describe, expect, test } from 'vitest'

import { collectPointerPoints } from '../../../../../packages/editor/src/symbols/drawing-canvas'

describe('symbol drawing pointer sampling', () => {
  test('keeps all browser-coalesced samples in order for a continuous stroke', () => {
    expect(collectPointerPoints({
      bounds: { left: 10, top: 20, width: 160, height: 160 },
      canvasSize: { width: 320, height: 320 },
      event: {
        clientX: 90,
        clientY: 100,
        getCoalescedEvents: () => [
          { clientX: 30, clientY: 40 },
          { clientX: 60, clientY: 70 },
          { clientX: 90, clientY: 100 }
        ]
      }
    })).toEqual([[40, 40], [100, 100], [160, 160]])
  })

  test('falls back to the pointer event when Chromium reports no coalesced samples', () => {
    expect(collectPointerPoints({
      bounds: { left: 10, top: 20, width: 160, height: 160 },
      canvasSize: { width: 320, height: 320 },
      event: {
        clientX: 90,
        clientY: 100,
        getCoalescedEvents: () => []
      }
    })).toEqual([[160, 160]])
  })
})
