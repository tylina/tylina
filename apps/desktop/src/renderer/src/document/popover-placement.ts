export const DOCUMENT_POPOVER_MARGIN_PX = 8
export const DOCUMENT_POPOVER_GAP_PX = 7

export interface DocumentPopoverRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface DocumentPopoverPlacement {
  left: number
  top: number
  width: number
  maxHeight: number
  placement: 'above' | 'below'
}

export function createDocumentPopoverPlacement({
  anchorRect,
  boundaryRect,
  popoverSize,
  horizontalAlignment = 'start',
  marginPx = DOCUMENT_POPOVER_MARGIN_PX,
  gapPx = DOCUMENT_POPOVER_GAP_PX
}: {
  anchorRect: DocumentPopoverRect
  boundaryRect: DocumentPopoverRect
  popoverSize: { width: number; height: number }
  horizontalAlignment?: 'start' | 'end'
  marginPx?: number
  gapPx?: number
}): DocumentPopoverPlacement {
  const margin = Math.max(0, marginPx)
  const gap = Math.max(0, gapPx)
  const innerLeft = boundaryRect.left + margin
  const innerTop = boundaryRect.top + margin
  const innerRight = boundaryRect.right - margin
  const innerBottom = boundaryRect.bottom - margin
  const innerHeight = Math.max(1, innerBottom - innerTop)
  const width = Math.max(
    1,
    Math.min(Math.max(1, popoverSize.width), Math.max(1, innerRight - innerLeft))
  )
  const preferredLeft = horizontalAlignment === 'end'
    ? anchorRect.right - width
    : anchorRect.left
  const left = clamp(
    preferredLeft,
    innerLeft,
    Math.max(innerLeft, innerRight - width)
  )
  const height = Math.max(1, popoverSize.height)
  const belowSpace = Math.min(
    innerHeight,
    Math.max(0, innerBottom - anchorRect.bottom - gap)
  )
  const aboveSpace = Math.min(
    innerHeight,
    Math.max(0, anchorRect.top - gap - innerTop)
  )
  const placement = belowSpace >= height || belowSpace >= aboveSpace
    ? 'below'
    : 'above'
  const availableHeight = placement === 'below' ? belowSpace : aboveSpace

  if (availableHeight <= 0) {
    return {
      left,
      top: innerTop,
      width,
      maxHeight: innerHeight,
      placement
    }
  }

  const visibleHeight = Math.min(height, availableHeight)
  const preferredTop = placement === 'below'
    ? anchorRect.bottom + gap
    : anchorRect.top - gap - visibleHeight
  return {
    left,
    top: clamp(
      preferredTop,
      innerTop,
      Math.max(innerTop, innerBottom - visibleHeight)
    ),
    width,
    maxHeight: availableHeight,
    placement
  }
}

export function intersectDocumentPopoverBoundaries(
  boundaries: readonly DocumentPopoverRect[]
): DocumentPopoverRect | null {
  if (boundaries.length === 0) return null
  const intersection = {
    left: Math.max(...boundaries.map((rect) => rect.left)),
    top: Math.max(...boundaries.map((rect) => rect.top)),
    right: Math.min(...boundaries.map((rect) => rect.right)),
    bottom: Math.min(...boundaries.map((rect) => rect.bottom))
  }
  return intersection.right > intersection.left &&
    intersection.bottom > intersection.top
    ? intersection
    : null
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum)
}
