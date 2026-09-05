import { describe, expect, test } from 'vitest'

import {
  slidesDragAutoScrollDelta,
  slidesDragAutoScrollMaximumStepPx
} from '../../../../../packages/editor/src/document/slides-drag-auto-scroll'

describe('Slides filmstrip drag auto-scroll', () => {
  test('scrolls only near a filmstrip edge and clamps the step', () => {
    expect(slidesDragAutoScrollDelta({ top: 100, bottom: 400, clientY: 250 })).toBe(0)
    expect(slidesDragAutoScrollDelta({ top: 100, bottom: 400, clientY: 110 })).toBeLessThan(0)
    expect(slidesDragAutoScrollDelta({ top: 100, bottom: 400, clientY: 390 })).toBeGreaterThan(0)
    expect(slidesDragAutoScrollDelta({ top: 100, bottom: 400, clientY: 0 }))
      .toBe(-slidesDragAutoScrollMaximumStepPx)
    expect(slidesDragAutoScrollDelta({ top: 100, bottom: 400, clientY: 500 }))
      .toBe(slidesDragAutoScrollMaximumStepPx)
  })
})
