import { useOwnedViewState } from '../document-tools/use-view-control'
import { TYLINA_PREVIEW_ZOOM_MIN, TYLINA_PREVIEW_ZOOM_MAX } from '@tylina/editor-host/view-control'
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject
} from 'react'

const DOCUMENT_PREVIEW_ZOOM_FACTORS = [
  TYLINA_PREVIEW_ZOOM_MIN,
  0.2,
  0.3,
  0.4,
  0.5,
  0.6,
  0.7,
  0.8,
  0.9,
  1,
  1.1,
  1.3,
  1.5,
  1.7,
  1.9,
  2.1,
  2.4,
  2.7,
  3,
  3.3,
  3.7,
  4.1,
  4.6,
  5.1,
  5.7,
  6.3,
  7,
  7.7,
  8.5,
  9.4,
  TYLINA_PREVIEW_ZOOM_MAX
] as const

const DEFAULT_DOCUMENT_PREVIEW_ZOOM = 1
const DOCUMENT_PREVIEW_ZOOM_WHEEL_LINE_PX = 20
const DOCUMENT_PREVIEW_ZOOM_WHEEL_THRESHOLD = 20
const DOM_DELTA_LINE = 1
const DOM_DELTA_PAGE = 2

export interface DocumentPreviewZoomWheelState {
  accumulatedDelta: number
}

export type DocumentPreviewZoomWheelAction = 'zoom-in' | 'zoom-out'

interface DocumentPreviewZoomWheelInput {
  ctrlKey: boolean
  metaKey: boolean
  deltaY: number
}

interface DocumentPreviewZoomAnchor {
  normalizedX: number
  normalizedY: number
  viewportX: number
  viewportY: number
}

interface DocumentPreviewViewportMetrics {
  width: number
  height: number
  padding: DocumentPreviewViewportPadding
}

interface DocumentPreviewViewportPadding {
  left: number
  right: number
  top: number
  bottom: number
}

interface PendingDocumentPreviewZoomAnchor {
  anchor: DocumentPreviewZoomAnchor
  zoomRatio: number
}

export interface DocumentPreviewZoomController {
  isZoomed: boolean
  percentage: number
  ratio: number
  stackStyle: CSSProperties
  handleWheel(event: WheelEvent): boolean
  reset(): void
}

export function nextDocumentPreviewZoomRatio(
  current: number,
  deltaY: number
): number {
  if (deltaY < 0) {
    return DOCUMENT_PREVIEW_ZOOM_FACTORS.find((factor) => factor > current) ?? current
  }
  if (deltaY > 0) {
    return [...DOCUMENT_PREVIEW_ZOOM_FACTORS]
      .reverse()
      .find((factor) => factor < current) ?? current
  }
  return current
}

export function shouldHandleDocumentPreviewZoomWheel(
  input: DocumentPreviewZoomWheelInput
): boolean {
  return (input.ctrlKey || input.metaKey) && input.deltaY !== 0
}

export function createDocumentPreviewZoomWheelState(): DocumentPreviewZoomWheelState {
  return { accumulatedDelta: 0 }
}

export function advanceDocumentPreviewZoomWheel(
  state: DocumentPreviewZoomWheelState,
  deltaY: number
): {
  action: DocumentPreviewZoomWheelAction | null
  state: DocumentPreviewZoomWheelState
} {
  const accumulatedDelta = state.accumulatedDelta + deltaY
  if (Math.abs(accumulatedDelta) < DOCUMENT_PREVIEW_ZOOM_WHEEL_THRESHOLD) {
    return {
      action: null,
      state: { accumulatedDelta }
    }
  }
  return {
    action: accumulatedDelta < 0 ? 'zoom-in' : 'zoom-out',
    state: createDocumentPreviewZoomWheelState()
  }
}

export function normalizeDocumentPreviewZoomWheelDelta({
  deltaMode,
  deltaY,
  viewportHeight
}: {
  deltaMode: number
  deltaY: number
  viewportHeight: number
}): number {
  if (deltaMode === DOM_DELTA_LINE) {
    return deltaY * DOCUMENT_PREVIEW_ZOOM_WHEEL_LINE_PX
  }
  if (deltaMode === DOM_DELTA_PAGE) {
    return deltaY * Math.max(0, viewportHeight)
  }
  return deltaY
}

export function captureDocumentPreviewZoomAnchor({
  clientPoint,
  stackRect,
  viewportRect
}: {
  clientPoint: { x: number; y: number }
  stackRect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>
  viewportRect: Pick<DOMRect, 'left' | 'top'>
}): DocumentPreviewZoomAnchor {
  return {
    normalizedX: clamp((clientPoint.x - stackRect.left) / Math.max(stackRect.width, 1), 0, 1),
    normalizedY: clamp((clientPoint.y - stackRect.top) / Math.max(stackRect.height, 1), 0, 1),
    viewportX: clientPoint.x - viewportRect.left,
    viewportY: clientPoint.y - viewportRect.top
  }
}

export function restoreDocumentPreviewZoomAnchor({
  anchor,
  currentScroll,
  stackRect,
  viewportRect
}: {
  anchor: DocumentPreviewZoomAnchor
  currentScroll: { left: number; top: number }
  stackRect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>
  viewportRect: Pick<DOMRect, 'left' | 'top'>
}): { left: number; top: number } {
  const pointX = stackRect.left + anchor.normalizedX * stackRect.width
  const pointY = stackRect.top + anchor.normalizedY * stackRect.height
  return {
    left: Math.max(
      0,
      currentScroll.left + pointX - (viewportRect.left + anchor.viewportX)
    ),
    top: Math.max(
      0,
      currentScroll.top + pointY - (viewportRect.top + anchor.viewportY)
    )
  }
}

export function computeSlidesPreviewZoomSize({
  aspectRatio,
  viewportSize,
  padding,
  zoomRatio
}: {
  aspectRatio: number
  viewportSize: { width: number; height: number }
  padding: DocumentPreviewViewportPadding
  zoomRatio: number
}): { width: number; height: number } | null {
  if (
    !Number.isFinite(aspectRatio) ||
    aspectRatio <= 0 ||
    viewportSize.width <= 0 ||
    viewportSize.height <= 0
  ) {
    return null
  }
  const availableWidth = Math.max(1, viewportSize.width - padding.left - padding.right)
  const availableHeight = Math.max(1, viewportSize.height - padding.top - padding.bottom)
  const baseWidth = Math.min(availableWidth, availableHeight * aspectRatio)
  return {
    width: baseWidth * zoomRatio,
    height: baseWidth / aspectRatio * zoomRatio
  }
}

export function useDocumentPreviewZoom({
  enabled,
  slidesModeEnabled,
  slidesPageAspectRatio,
  documentSurfaceRef,
  slidesStageRef,
  stackRef
}: {
  enabled: boolean
  slidesModeEnabled: boolean
  slidesPageAspectRatio: number | null
  documentSurfaceRef: RefObject<HTMLElement | null>
  slidesStageRef: RefObject<HTMLDivElement | null>
  stackRef: RefObject<HTMLDivElement | null>
}): DocumentPreviewZoomController {
  const [ratio, setRatio] = useState(DEFAULT_DOCUMENT_PREVIEW_ZOOM)
  const [slidesViewportMetrics, setSlidesViewportMetrics] =
    useState<DocumentPreviewViewportMetrics | null>(null)
  const pendingAnchorRef = useRef<PendingDocumentPreviewZoomAnchor | null>(null)
  const ratioRef = useRef(ratio)
  const wheelStateRef = useRef(createDocumentPreviewZoomWheelState())
  ratioRef.current = ratio

  useLayoutEffect(() => {
    if (!slidesModeEnabled) {
      setSlidesViewportMetrics(null)
      return
    }
    const stage = slidesStageRef.current
    if (!stage) return

    const measure = (): void => {
      const styles = window.getComputedStyle(stage)
      const next = {
        width: stage.clientWidth,
        height: stage.clientHeight,
        padding: {
          left: cssPixelValue(styles.paddingLeft),
          right: cssPixelValue(styles.paddingRight),
          top: cssPixelValue(styles.paddingTop),
          bottom: cssPixelValue(styles.paddingBottom)
        }
      }
      setSlidesViewportMetrics((current) => areViewportMetricsEqual(current, next)
        ? current
        : next)
    }

    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [slidesModeEnabled, slidesStageRef])

  const scrollViewport = useCallback((): HTMLElement | null => {
    return slidesModeEnabled ? slidesStageRef.current : documentSurfaceRef.current
  }, [documentSurfaceRef, slidesModeEnabled, slidesStageRef])

  const captureAnchor = useCallback((clientPoint?: { x: number; y: number }) => {
    const viewport = scrollViewport()
    const stack = stackRef.current
    if (!viewport || !stack) return null
    const viewportRect = viewport.getBoundingClientRect()
    const point = clientPoint ?? {
      x: viewportRect.left + viewportRect.width / 2,
      y: viewportRect.top + viewportRect.height / 2
    }
    return captureDocumentPreviewZoomAnchor({
      clientPoint: point,
      stackRect: stack.getBoundingClientRect(),
      viewportRect
    })
  }, [scrollViewport, stackRef])

  const setZoomWithAnchor = useCallback((
    nextRatio: number,
    clientPoint?: { x: number; y: number }
  ): void => {
    if (nextRatio === ratioRef.current) return
    const anchor = captureAnchor(clientPoint)
    pendingAnchorRef.current = anchor ? { anchor, zoomRatio: nextRatio } : null
    ratioRef.current = nextRatio
    setRatio(nextRatio)
  }, [captureAnchor])

  const handleWheel = useCallback((event: WheelEvent): boolean => {
    if (!enabled || !shouldHandleDocumentPreviewZoomWheel(event)) return false
    event.preventDefault()
    const viewport = scrollViewport()
    const result = advanceDocumentPreviewZoomWheel(
      wheelStateRef.current,
      normalizeDocumentPreviewZoomWheelDelta({
        deltaMode: event.deltaMode,
        deltaY: event.deltaY,
        viewportHeight: viewport?.clientHeight ?? 0
      })
    )
    wheelStateRef.current = result.state
    if (!result.action) return true
    const nextRatio = nextDocumentPreviewZoomRatio(
      ratioRef.current,
      result.action === 'zoom-in' ? -1 : 1
    )
    setZoomWithAnchor(nextRatio, { x: event.clientX, y: event.clientY })
    return true
  }, [enabled, scrollViewport, setZoomWithAnchor])

  const reset = useCallback((): void => {
    wheelStateRef.current = createDocumentPreviewZoomWheelState()
    setZoomWithAnchor(DEFAULT_DOCUMENT_PREVIEW_ZOOM)
  }, [setZoomWithAnchor])

  useOwnedViewState('zoom', enabled ? ratio : null, enabled ? (value) => {
    if (value === DEFAULT_DOCUMENT_PREVIEW_ZOOM) reset()
    else setZoomWithAnchor(value)
  } : undefined)

  useLayoutEffect(() => {
    const pending = pendingAnchorRef.current
    if (!pending || pending.zoomRatio !== ratio) return
    pendingAnchorRef.current = null
    const viewport = scrollViewport()
    const stack = stackRef.current
    if (!viewport || !stack) return
    const position = restoreDocumentPreviewZoomAnchor({
      anchor: pending.anchor,
      currentScroll: { left: viewport.scrollLeft, top: viewport.scrollTop },
      stackRect: stack.getBoundingClientRect(),
      viewportRect: viewport.getBoundingClientRect()
    })
    if (typeof viewport.scrollTo === 'function') {
      viewport.scrollTo({ ...position, behavior: 'auto' })
    } else {
      viewport.scrollLeft = position.left
      viewport.scrollTop = position.top
    }
  }, [ratio, scrollViewport, stackRef])

  const slidesSize = slidesViewportMetrics && slidesPageAspectRatio
    ? computeSlidesPreviewZoomSize({
        aspectRatio: slidesPageAspectRatio,
        viewportSize: slidesViewportMetrics,
        padding: slidesViewportMetrics.padding,
        zoomRatio: ratio
      })
    : null
  const stackStyle: CSSProperties = slidesModeEnabled
    ? slidesSize
      ? { width: `${slidesSize.width}px`, height: `${slidesSize.height}px` }
      : {}
    : { width: `${Math.round(ratio * 100)}%` }

  return {
    isZoomed: ratio !== DEFAULT_DOCUMENT_PREVIEW_ZOOM,
    percentage: Math.round(ratio * 100),
    ratio,
    stackStyle,
    handleWheel,
    reset
  }
}

function areViewportMetricsEqual(
  current: DocumentPreviewViewportMetrics | null,
  next: DocumentPreviewViewportMetrics
): boolean {
  return current?.width === next.width &&
    current.height === next.height &&
    current.padding.left === next.padding.left &&
    current.padding.right === next.padding.right &&
    current.padding.top === next.padding.top &&
    current.padding.bottom === next.padding.bottom
}

function cssPixelValue(value: string): number {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value))
}
