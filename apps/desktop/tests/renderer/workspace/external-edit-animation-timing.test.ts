import { describe, expect, test } from 'vitest'

import { createExternalEditAnimationTiming } from '../../../src/renderer/src/workspace/external-edit-animation-timing'

describe('external edit animation timing', () => {
  test('maps provider-confirmed change volume from two to five seconds', () => {
    expect(createExternalEditAnimationTiming({
      changedSourceUnits: 0,
      frameCount: 1
    }).durationMs).toBe(2_000)
    expect(createExternalEditAnimationTiming({
      changedSourceUnits: 600,
      frameCount: 1
    }).durationMs).toBe(3_500)
    expect(createExternalEditAnimationTiming({
      changedSourceUnits: 1_200,
      frameCount: 1
    }).durationMs).toBe(5_000)
  })

  test('caps large edits and divides the target duration across frames', () => {
    expect(createExternalEditAnimationTiming({
      changedSourceUnits: 12_000,
      frameCount: 48
    })).toEqual({
      durationMs: 5_000,
      targetFrameMs: 5000 / 48
    })
  })

  test('sanitizes invalid measurements and empty frame counts', () => {
    expect(createExternalEditAnimationTiming({
      changedSourceUnits: Number.NaN,
      frameCount: 0
    })).toEqual({
      durationMs: 2_000,
      targetFrameMs: 2_000
    })
  })
})
