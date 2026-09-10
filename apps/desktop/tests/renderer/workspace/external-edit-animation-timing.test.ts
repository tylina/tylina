import { describe, expect, test } from 'vitest'

import { createExternalEditAnimationTiming, nextExternalEditFrameIndex } from '../../../../../packages/editor/src/workspace/external-edit-animation-timing'

describe('external edit animation timing', () => {
  test('maps provider-confirmed change volume from three to six seconds', () => {
    expect(createExternalEditAnimationTiming({
      changedSourceUnits: 0,
      frameCount: 1
    }).durationMs).toBe(3_000)
    expect(createExternalEditAnimationTiming({
      changedSourceUnits: 600,
      frameCount: 1
    }).durationMs).toBe(4_500)
    expect(createExternalEditAnimationTiming({
      changedSourceUnits: 1_200,
      frameCount: 1
    }).durationMs).toBe(6_000)
  })

  test('caps large edits and divides the target duration across frames', () => {
    expect(createExternalEditAnimationTiming({
      changedSourceUnits: 12_000,
      frameCount: 48
    })).toEqual({
      durationMs: 6_000,
      targetFrameMs: 6000 / 48
    })
  })

  test('sanitizes invalid measurements and empty frame counts', () => {
    expect(createExternalEditAnimationTiming({
      changedSourceUnits: Number.NaN,
      frameCount: 0
    })).toEqual({
      durationMs: 3_000,
      targetFrameMs: 3_000
    })
  })
})


test('slow frames cannot skip the completion or start of an independent paragraph edit', () => {
  const frames = [0, 0, 0, 1, 1, 2].map((typingGroup) => ({ typingGroup }))
  expect([0, 2, 3, 4, 5].map((current) => nextExternalEditFrameIndex(frames, current, 8))).toEqual([2, 3, 4, 5, 5])
  expect(nextExternalEditFrameIndex(frames, 0, 1)).toBe(1)
  expect(nextExternalEditFrameIndex([{}, {}, {}, {}], 0, 3)).toBe(3)
})
