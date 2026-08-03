import { useCallback, useEffect, useRef, type WheelEvent } from 'react'

import type { PresenterKeyboardAction } from '../presenter/model'

const SLIDES_WHEEL_GESTURE_QUIET_MS = 120
const SLIDES_WHEEL_THRESHOLD_PX = 48
const SLIDES_WHEEL_MOMENTUM_DECAY_RATIO = 0.5
const SLIDES_WHEEL_NEW_IMPULSE_RATIO = 2
const SLIDES_WHEEL_NEW_IMPULSE_MINIMUM_PX = 6
const WHEEL_LINE_HEIGHT_PX = 16
const WHEEL_PAGE_HEIGHT_PX = 120

export interface SlidesWheelGestureState {
  accumulatedDelta: number
  direction: -1 | 0 | 1
  lastEventAt: number | null
  lastMagnitude: number
  locked: boolean
  momentumMinimumMagnitude: number
  momentumPeakMagnitude: number
}

interface SlidesWheelGestureInput {
  deltaX: number
  deltaY: number
  deltaMode: number
  timeStamp: number
  ctrlKey?: boolean
  metaKey?: boolean
}

interface SlidesWheelGestureResult {
  state: SlidesWheelGestureState
  action: Extract<PresenterKeyboardAction, 'previous-page' | 'next-page'> | null
  consume: boolean
}

export function createSlidesWheelGestureState(): SlidesWheelGestureState {
  return {
    accumulatedDelta: 0,
    direction: 0,
    lastEventAt: null,
    lastMagnitude: 0,
    locked: false,
    momentumMinimumMagnitude: 0,
    momentumPeakMagnitude: 0
  }
}

export function advanceSlidesWheelGesture(
  current: SlidesWheelGestureState,
  input: SlidesWheelGestureInput
): SlidesWheelGestureResult {
  if (
    input.ctrlKey ||
    input.metaKey ||
    Math.abs(input.deltaY) <= Math.abs(input.deltaX)
  ) {
    return { state: current, action: null, consume: false }
  }

  const delta = normalizeWheelDelta(input.deltaY, input.deltaMode)
  if (Math.abs(delta) < 0.5) {
    return { state: current, action: null, consume: false }
  }

  const isNewGesture = current.lastEventAt === null ||
    input.timeStamp - current.lastEventAt > SLIDES_WHEEL_GESTURE_QUIET_MS ||
    input.timeStamp < current.lastEventAt
  let base = isNewGesture ? createSlidesWheelGestureState() : current
  const direction = delta > 0 ? 1 : -1
  const magnitude = Math.abs(delta)
  if (base.locked && !isNewTouchpadImpulse(base, magnitude)) {
    const extendsPeak = magnitude > base.momentumPeakMagnitude
    return {
      state: {
        ...base,
        lastEventAt: input.timeStamp,
        lastMagnitude: magnitude,
        momentumMinimumMagnitude: extendsPeak
          ? magnitude
          : Math.min(base.momentumMinimumMagnitude, magnitude),
        momentumPeakMagnitude: Math.max(base.momentumPeakMagnitude, magnitude)
      },
      action: null,
      consume: true
    }
  }
  if (base.locked) base = createSlidesWheelGestureState()

  const accumulatedDelta = base.direction === 0 || base.direction === direction
    ? base.accumulatedDelta + delta
    : delta
  const thresholdReached = Math.abs(accumulatedDelta) >= SLIDES_WHEEL_THRESHOLD_PX
  return {
    state: {
      accumulatedDelta: thresholdReached ? 0 : accumulatedDelta,
      direction,
      lastEventAt: input.timeStamp,
      lastMagnitude: magnitude,
      locked: thresholdReached,
      momentumMinimumMagnitude: thresholdReached ? magnitude : 0,
      momentumPeakMagnitude: thresholdReached ? magnitude : 0
    },
    action: thresholdReached
      ? direction > 0 ? 'next-page' : 'previous-page'
      : null,
    consume: true
  }
}

function isNewTouchpadImpulse(
  state: SlidesWheelGestureState,
  magnitude: number
): boolean {
  const momentumHasDecayed = state.momentumPeakMagnitude > 0 &&
    state.momentumMinimumMagnitude <=
      state.momentumPeakMagnitude * SLIDES_WHEEL_MOMENTUM_DECAY_RATIO
  return momentumHasDecayed &&
    magnitude >= SLIDES_WHEEL_NEW_IMPULSE_MINIMUM_PX &&
    magnitude >= state.lastMagnitude * SLIDES_WHEEL_NEW_IMPULSE_RATIO
}

export function useSlidesWheelNavigation({
  enabled,
  onAction
}: {
  enabled: boolean
  onAction(action: Extract<
    PresenterKeyboardAction,
    'previous-page' | 'next-page'
  >): void
}): (event: WheelEvent<HTMLElement>) => void {
  const gestureRef = useRef(createSlidesWheelGestureState())

  useEffect(() => {
    if (!enabled) gestureRef.current = createSlidesWheelGestureState()
  }, [enabled])

  return useCallback((event: WheelEvent<HTMLElement>): void => {
    if (!enabled) return
    const result = advanceSlidesWheelGesture(gestureRef.current, event)
    gestureRef.current = result.state
    if (!result.consume) return
    event.preventDefault()
    if (result.action) onAction(result.action)
  }, [enabled, onAction])
}

function normalizeWheelDelta(delta: number, deltaMode: number): number {
  if (deltaMode === 1) return delta * WHEEL_LINE_HEIGHT_PX
  if (deltaMode === 2) return delta * WHEEL_PAGE_HEIGHT_PX
  return delta
}
