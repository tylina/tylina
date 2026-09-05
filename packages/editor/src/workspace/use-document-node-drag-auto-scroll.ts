import { useCallback, useEffect, useRef, type RefObject } from 'react'

const EDGE_SIZE_PX = 48
const MAX_SCROLL_PER_FRAME_PX = 16

export function documentNodeDragScrollDelta({
  clientY,
  top,
  bottom
}: {
  clientY: number
  top: number
  bottom: number
}): number {
  if (!Number.isFinite(clientY) || bottom <= top) return 0
  const edgeSize = Math.min(EDGE_SIZE_PX, (bottom - top) / 2)
  if (clientY < top || clientY > bottom || edgeSize <= 0) return 0
  if (clientY < top + edgeSize) {
    return -Math.ceil(MAX_SCROLL_PER_FRAME_PX * (top + edgeSize - clientY) / edgeSize)
  }
  if (clientY > bottom - edgeSize) {
    return Math.ceil(MAX_SCROLL_PER_FRAME_PX * (clientY - (bottom - edgeSize)) / edgeSize)
  }
  return 0
}

export function useDocumentNodeDragAutoScroll(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean
): {
  updatePointer(clientY: number): void
  stop(): void
} {
  const activeRef = useRef(active)
  const deltaRef = useRef(0)
  const frameRef = useRef<number | null>(null)
  activeRef.current = active

  const stop = useCallback((): void => {
    deltaRef.current = 0
    if (frameRef.current === null) return
    window.cancelAnimationFrame(frameRef.current)
    frameRef.current = null
  }, [])

  const runFrame = useCallback((): void => {
    frameRef.current = null
    const container = containerRef.current
    const delta = deltaRef.current
    if (!activeRef.current || !container || delta === 0) return
    const maximum = Math.max(0, container.scrollHeight - container.clientHeight)
    const next = Math.max(0, Math.min(maximum, container.scrollTop + delta))
    if (next === container.scrollTop) {
      deltaRef.current = 0
      return
    }
    container.scrollTop = next
    frameRef.current = window.requestAnimationFrame(runFrame)
  }, [containerRef])

  const updatePointer = useCallback((clientY: number): void => {
    const container = containerRef.current
    if (!activeRef.current || !container) {
      stop()
      return
    }
    const bounds = container.getBoundingClientRect()
    deltaRef.current = documentNodeDragScrollDelta({
      clientY,
      top: bounds.top,
      bottom: bounds.bottom
    })
    if (deltaRef.current === 0) {
      stop()
      return
    }
    if (frameRef.current === null) {
      frameRef.current = window.requestAnimationFrame(runFrame)
    }
  }, [containerRef, runFrame, stop])

  useEffect(() => {
    if (!active) stop()
  }, [active, stop])

  useEffect(() => stop, [stop])

  return { updatePointer, stop }
}
