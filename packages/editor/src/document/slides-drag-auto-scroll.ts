export const slidesDragAutoScrollEdgePx = 56
export const slidesDragAutoScrollMaximumStepPx = 18

export interface SlidesDragAutoScroller {
  updatePointer(clientY: number): void
  stop(): void
}

export function createSlidesDragAutoScroller({
  getContainer
}: {
  getContainer: () => HTMLElement | null
}): SlidesDragAutoScroller {
  let pointerY: number | null = null
  let frame: number | null = null

  const schedule = (): void => {
    if (frame !== null || pointerY === null) return
    frame = window.requestAnimationFrame(tick)
  }
  const tick = (): void => {
    frame = null
    const container = getContainer()
    if (!container || pointerY === null) return
    const bounds = container.getBoundingClientRect()
    const delta = slidesDragAutoScrollDelta({
      clientY: pointerY,
      top: bounds.top,
      bottom: bounds.bottom
    })
    if (delta !== 0) container.scrollTop += delta
    schedule()
  }
  const stop = (): void => {
    pointerY = null
    if (frame !== null) window.cancelAnimationFrame(frame)
    frame = null
  }

  return {
    updatePointer(clientY) {
      pointerY = clientY
      schedule()
    },
    stop
  }
}

export function slidesDragAutoScrollDelta({
  bottom,
  clientY,
  top
}: {
  bottom: number
  clientY: number
  top: number
}): number {
  const height = Math.max(0, bottom - top)
  const edge = Math.min(slidesDragAutoScrollEdgePx, height / 3)
  if (edge <= 0) return 0
  if (clientY < top + edge) {
    const intensity = Math.min(1, Math.max(0, (top + edge - clientY) / edge))
    return -slidesDragAutoScrollMaximumStepPx * intensity
  }
  if (clientY > bottom - edge) {
    const intensity = Math.min(1, Math.max(0, (clientY - (bottom - edge)) / edge))
    return slidesDragAutoScrollMaximumStepPx * intensity
  }
  return 0
}
