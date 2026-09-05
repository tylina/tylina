import { describe, expect, test } from 'vitest'

import {
  advanceSlidesWheelGesture,
  createSlidesWheelGestureState
} from '../../../../../packages/editor/src/document/slides-wheel-navigation'

describe('Slides Mode wheel navigation', () => {
  test('turns one vertical wheel gesture into one page action', () => {
    let state = createSlidesWheelGestureState()
    const first = advanceSlidesWheelGesture(state, {
      deltaX: 0,
      deltaY: 24,
      deltaMode: 0,
      timeStamp: 100
    })
    state = first.state
    expect(first.action).toBeNull()
    expect(first.consume).toBe(true)

    const threshold = advanceSlidesWheelGesture(state, {
      deltaX: 0,
      deltaY: 28,
      deltaMode: 0,
      timeStamp: 112
    })
    state = threshold.state
    expect(threshold.action).toBe('next-page')

    const inertia = advanceSlidesWheelGesture(state, {
      deltaX: 0,
      deltaY: 120,
      deltaMode: 0,
      timeStamp: 140
    })
    expect(inertia.action).toBeNull()
    expect(inertia.consume).toBe(true)
  })

  test('starts a previous-page gesture after the wheel becomes quiet', () => {
    const moved = advanceSlidesWheelGesture(createSlidesWheelGestureState(), {
      deltaX: 0,
      deltaY: 80,
      deltaMode: 0,
      timeStamp: 100
    })
    const reversed = advanceSlidesWheelGesture(moved.state, {
      deltaX: 0,
      deltaY: -80,
      deltaMode: 0,
      timeStamp: 400
    })

    expect(reversed.action).toBe('previous-page')
  })

  test('ignores a long momentum tail but accepts the next deliberate touchpad impulse', () => {
    const firstPage = advanceSlidesWheelGesture(createSlidesWheelGestureState(), {
      deltaX: 0,
      deltaY: 80,
      deltaMode: 0,
      timeStamp: 100
    })
    let state = firstPage.state
    const momentumActions = []
    for (const [timeStamp, deltaY] of [
      [140, 30],
      [180, 24],
      [220, 20],
      [260, 16],
      [300, 14],
      [340, 12],
      [380, 10],
      [420, 8],
      [460, 6]
    ]) {
      const momentum = advanceSlidesWheelGesture(state, {
        deltaX: 0,
        deltaY,
        deltaMode: 0,
        timeStamp
      })
      state = momentum.state
      momentumActions.push(momentum.action)
    }
    const secondPage = advanceSlidesWheelGesture(state, {
      deltaX: 0,
      deltaY: 60,
      deltaMode: 0,
      timeStamp: 480
    })

    expect(firstPage.action).toBe('next-page')
    expect(momentumActions).toEqual(Array.from({ length: 9 }, () => null))
    expect(secondPage.action).toBe('next-page')
  })

  test('leaves horizontal and zoom gestures to their owning surface', () => {
    const horizontal = advanceSlidesWheelGesture(createSlidesWheelGestureState(), {
      deltaX: 90,
      deltaY: 20,
      deltaMode: 0,
      timeStamp: 100
    })
    const zoom = advanceSlidesWheelGesture(createSlidesWheelGestureState(), {
      deltaX: 0,
      deltaY: 90,
      deltaMode: 0,
      timeStamp: 100,
      ctrlKey: true
    })

    expect(horizontal).toMatchObject({ action: null, consume: false })
    expect(zoom).toMatchObject({ action: null, consume: false })
  })
})
