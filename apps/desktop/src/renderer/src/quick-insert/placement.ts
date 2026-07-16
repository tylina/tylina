export interface QuickInsertAnchorRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface QuickInsertPlacement {
  left: number
  top: number
  width: number
  height: number
  placement: 'above' | 'below'
}

const POPOVER_MARGIN_PX = 12
const POPOVER_GAP_PX = 8
const POPOVER_MAX_HEIGHT_PX = 520

export function createQuickInsertPlacement({
  anchorRect,
  popoverSize,
  viewportSize
}: {
  anchorRect: QuickInsertAnchorRect
  popoverSize: { width: number; height: number }
  viewportSize: { width: number; height: number }
}): QuickInsertPlacement {
  const width = Math.max(1, Math.min(
    popoverSize.width,
    viewportSize.width - POPOVER_MARGIN_PX * 2
  ))
  const left = clamp(
    anchorRect.left,
    POPOVER_MARGIN_PX,
    Math.max(POPOVER_MARGIN_PX, viewportSize.width - POPOVER_MARGIN_PX - width)
  )
  const belowSpace = Math.max(
    0,
    viewportSize.height - POPOVER_MARGIN_PX - anchorRect.bottom - POPOVER_GAP_PX
  )
  const aboveSpace = Math.max(0, anchorRect.top - POPOVER_GAP_PX - POPOVER_MARGIN_PX)
  const placement = belowSpace >= Math.min(popoverSize.height, POPOVER_MAX_HEIGHT_PX) ||
    belowSpace >= aboveSpace
    ? 'below'
    : 'above'
  const availableHeight = placement === 'below' ? belowSpace : aboveSpace
  const height = Math.max(1, Math.min(
    POPOVER_MAX_HEIGHT_PX,
    popoverSize.height,
    availableHeight
  ))
  return {
    left,
    top: placement === 'below'
      ? anchorRect.bottom + POPOVER_GAP_PX
      : anchorRect.top - POPOVER_GAP_PX - height,
    width,
    height,
    placement
  }
}

export function createQuickInsertAnchorRect(
  rects: readonly QuickInsertAnchorRect[]
): QuickInsertAnchorRect | null {
  if (rects.length === 0) return null
  return {
    left: Math.min(...rects.map((rect) => rect.left)),
    top: Math.min(...rects.map((rect) => rect.top)),
    right: Math.max(...rects.map((rect) => rect.right)),
    bottom: Math.max(...rects.map((rect) => rect.bottom))
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum)
}
