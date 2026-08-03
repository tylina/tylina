import { useCallback, useEffect, useRef, type RefObject } from 'react'

import { createPagePointFromClientPoint } from '../editor/state'
import type {
  PreviewPagePoint,
  PreviewPagePointerPoint
} from './preview-pane-types'

const DRAG_SCROLL_EDGE_SIZE_PX = 56
const MAX_DRAG_SCROLL_PER_FRAME_PX = 18

interface PreviewPageGeometry {
  pageIndex: number
  pageSize: {
    width: number
    height: number
  }
  pageRect: {
    left: number
    top: number
    width: number
    height: number
  }
}

interface PreviewDragPage {
  pageIndex: number
  pageSize: {
    width: number
    height: number
  }
}

interface PreviewDragPointer {
  clientPoint: {
    x: number
    y: number
  }
  shiftKey: boolean
}

export function resolvePreviewPagePointFromGeometry({
  clientPoint,
  pages
}: {
  clientPoint: { x: number; y: number }
  pages: readonly PreviewPageGeometry[]
}): PreviewPagePoint | null {
  let nearest:
    | {
        page: PreviewPageGeometry
        distanceSquared: number
        clampedClientPoint: { x: number; y: number }
      }
    | null = null

  for (const page of pages) {
    if (!isUsablePreviewPageGeometry(page)) continue
    const right = page.pageRect.left + page.pageRect.width
    const bottom = page.pageRect.top + page.pageRect.height
    const clampedClientPoint = {
      x: clamp(clientPoint.x, page.pageRect.left, right),
      y: clamp(clientPoint.y, page.pageRect.top, bottom)
    }
    const distanceSquared =
      (clientPoint.x - clampedClientPoint.x) ** 2 +
      (clientPoint.y - clampedClientPoint.y) ** 2
    if (nearest && nearest.distanceSquared <= distanceSquared) continue
    nearest = { page, distanceSquared, clampedClientPoint }
  }

  if (!nearest) return null
  return {
    pageIndex: nearest.page.pageIndex,
    pagePoint: createPagePointFromClientPoint({
      clientPoint: nearest.clampedClientPoint,
      pageRect: nearest.page.pageRect,
      pageSize: nearest.page.pageSize
    })
  }
}

export function resolvePreviewPagePointerPoint({
  documentSurface,
  pages,
  clientPoint,
  shiftKey
}: {
  documentSurface: HTMLElement | null
  pages: readonly PreviewDragPage[]
  clientPoint: { x: number; y: number }
  shiftKey: boolean
}): PreviewPagePointerPoint | null {
  if (!documentSurface) return null
  const pagesByIndex = new Map(pages.map((page) => [page.pageIndex, page]))
  const geometries = [...documentSurface.querySelectorAll<HTMLElement>(
    '.typstPage[data-page-index]'
  )].flatMap((element) => {
    const pageIndex = Number(element.dataset.pageIndex)
    const page = Number.isInteger(pageIndex) ? pagesByIndex.get(pageIndex) : undefined
    if (!page) return []
    return [{
      pageIndex,
      pageSize: page.pageSize,
      pageRect: element.getBoundingClientRect()
    }]
  })
  const hit = resolvePreviewPagePointFromGeometry({ clientPoint, pages: geometries })
  return hit ? { ...hit, clientPoint, shiftKey } : null
}

export function documentPageDragScrollDelta({
  clientY,
  top,
  bottom
}: {
  clientY: number
  top: number
  bottom: number
}): number {
  if (!Number.isFinite(clientY) || bottom <= top) return 0
  const edgeSize = Math.min(DRAG_SCROLL_EDGE_SIZE_PX, (bottom - top) / 2)
  if (edgeSize <= 0) return 0
  if (clientY <= top) return -MAX_DRAG_SCROLL_PER_FRAME_PX
  if (clientY >= bottom) return MAX_DRAG_SCROLL_PER_FRAME_PX
  if (clientY < top + edgeSize) {
    return -Math.ceil(
      MAX_DRAG_SCROLL_PER_FRAME_PX * (top + edgeSize - clientY) / edgeSize
    )
  }
  if (clientY > bottom - edgeSize) {
    return Math.ceil(
      MAX_DRAG_SCROLL_PER_FRAME_PX * (clientY - (bottom - edgeSize)) / edgeSize
    )
  }
  return 0
}

export function usePreviewPageDragAutoScroll({
  documentSurfaceRef,
  scrollViewportRef = documentSurfaceRef,
  pages,
  onDragMove
}: {
  documentSurfaceRef: RefObject<HTMLElement | null>
  scrollViewportRef?: RefObject<HTMLElement | null>
  pages: readonly PreviewDragPage[]
  onDragMove?: (point: PreviewPagePointerPoint) => void
}): {
  start(pointer: PreviewDragPointer): void
  updatePointer(pointer: PreviewDragPointer): void
  stop(): void
} {
  const activeRef = useRef(false)
  const frameRef = useRef<number | null>(null)
  const pointerRef = useRef<PreviewDragPointer | null>(null)
  const pagesRef = useRef(pages)
  const onDragMoveRef = useRef(onDragMove)
  pagesRef.current = pages
  onDragMoveRef.current = onDragMove

  const cancelFrame = useCallback((): void => {
    if (frameRef.current === null) return
    window.cancelAnimationFrame(frameRef.current)
    frameRef.current = null
  }, [])

  const stop = useCallback((): void => {
    activeRef.current = false
    pointerRef.current = null
    cancelFrame()
  }, [cancelFrame])

  const runFrame = useCallback(function runDragScrollFrame(): void {
    frameRef.current = null
    const surface = documentSurfaceRef.current
    const scrollViewport = scrollViewportRef.current
    const pointer = pointerRef.current
    if (
      !activeRef.current ||
      !surface ||
      !scrollViewport ||
      !pointer ||
      !onDragMoveRef.current
    ) return
    const bounds = scrollViewport.getBoundingClientRect()
    const delta = documentPageDragScrollDelta({
      clientY: pointer.clientPoint.y,
      top: bounds.top,
      bottom: bounds.bottom
    })
    const maximum = Math.max(0, scrollViewport.scrollHeight - scrollViewport.clientHeight)
    const nextScrollTop = clamp(scrollViewport.scrollTop + delta, 0, maximum)
    if (delta === 0 || nextScrollTop === scrollViewport.scrollTop) return

    scrollViewport.scrollTop = nextScrollTop
    const hit = resolvePreviewPagePointerPoint({
      documentSurface: surface,
      pages: pagesRef.current,
      clientPoint: pointer.clientPoint,
      shiftKey: pointer.shiftKey
    })
    if (hit) onDragMoveRef.current(hit)
    if (activeRef.current) {
      frameRef.current = window.requestAnimationFrame(runDragScrollFrame)
    }
  }, [documentSurfaceRef, scrollViewportRef])

  const scheduleForPointer = useCallback((pointer: PreviewDragPointer): void => {
    pointerRef.current = pointer
    const scrollViewport = scrollViewportRef.current
    if (!activeRef.current || !scrollViewport || !onDragMoveRef.current) {
      cancelFrame()
      return
    }
    const bounds = scrollViewport.getBoundingClientRect()
    const delta = documentPageDragScrollDelta({
      clientY: pointer.clientPoint.y,
      top: bounds.top,
      bottom: bounds.bottom
    })
    if (delta === 0) {
      cancelFrame()
      return
    }
    if (frameRef.current === null) {
      frameRef.current = window.requestAnimationFrame(runFrame)
    }
  }, [cancelFrame, runFrame, scrollViewportRef])

  const start = useCallback((pointer: PreviewDragPointer): void => {
    activeRef.current = true
    scheduleForPointer(pointer)
  }, [scheduleForPointer])

  const updatePointer = useCallback((pointer: PreviewDragPointer): void => {
    if (!activeRef.current) return
    scheduleForPointer(pointer)
  }, [scheduleForPointer])

  useEffect(() => stop, [stop])

  return { start, updatePointer, stop }
}

function isUsablePreviewPageGeometry(page: PreviewPageGeometry): boolean {
  return Number.isFinite(page.pageRect.left) &&
    Number.isFinite(page.pageRect.top) &&
    Number.isFinite(page.pageRect.width) &&
    Number.isFinite(page.pageRect.height) &&
    page.pageRect.width > 0 &&
    page.pageRect.height > 0 &&
    page.pageSize.width > 0 &&
    page.pageSize.height > 0
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value))
}
