export interface SymbolPaletteAnchorRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface SymbolPalettePlacement {
  left: number
  top: number
  placement: 'above' | 'below'
}

export function createSymbolPaletteAnchorRect(
  rects: SymbolPaletteAnchorRect[]
): SymbolPaletteAnchorRect | null {
  if (rects.length === 0) {
    return null
  }
  return {
    left: Math.min(...rects.map((rect) => rect.left)),
    top: Math.min(...rects.map((rect) => rect.top)),
    right: Math.max(...rects.map((rect) => rect.right)),
    bottom: Math.max(...rects.map((rect) => rect.bottom))
  }
}

const PALETTE_MARGIN_PX = 12
const PALETTE_GAP_PX = 8

export function createSymbolPalettePlacement({
  anchorRect,
  paletteSize,
  viewportSize
}: {
  anchorRect: SymbolPaletteAnchorRect
  paletteSize: { width: number; height: number }
  viewportSize: { width: number; height: number }
}): SymbolPalettePlacement {
  const left = clamp(
    anchorRect.left,
    PALETTE_MARGIN_PX,
    Math.max(PALETTE_MARGIN_PX, viewportSize.width - PALETTE_MARGIN_PX - paletteSize.width)
  )
  const belowTop = anchorRect.bottom + PALETTE_GAP_PX
  const aboveTop = anchorRect.top - PALETTE_GAP_PX - paletteSize.height
  const canFitBelow = belowTop + paletteSize.height <= viewportSize.height - PALETTE_MARGIN_PX
  const canFitAbove = aboveTop >= PALETTE_MARGIN_PX

  if (canFitBelow || !canFitAbove) {
    return {
      left,
      top: clamp(
        belowTop,
        PALETTE_MARGIN_PX,
        Math.max(PALETTE_MARGIN_PX, viewportSize.height - PALETTE_MARGIN_PX - paletteSize.height)
      ),
      placement: 'below'
    }
  }

  return { left, top: aboveTop, placement: 'above' }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum)
}
