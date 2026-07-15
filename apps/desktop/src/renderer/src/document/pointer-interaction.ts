export const DOCUMENT_DRAG_CLICK_TOLERANCE_PX = 4

export interface DocumentPointerClientPoint {
  clientPoint: { x: number; y: number }
  shiftKey: boolean
}

export interface DocumentPointerDragAnchor extends DocumentPointerClientPoint {
  renderGeneration: number
  sourceRevision: number
}

export type DocumentPointerEndAction = 'click' | 'shift-click' | 'drag' | 'ignore'

export function isDocumentDragPastClickTolerance(
  anchor: DocumentPointerClientPoint,
  point: DocumentPointerClientPoint
): boolean {
  return (
    Math.hypot(
      point.clientPoint.x - anchor.clientPoint.x,
      point.clientPoint.y - anchor.clientPoint.y
    ) > DOCUMENT_DRAG_CLICK_TOLERANCE_PX
  )
}

export function createDocumentPointerEndAction({
  anchor,
  point,
  currentRenderGeneration,
  currentSourceRevision,
  hasSelectedSourceRange
}: {
  anchor: DocumentPointerDragAnchor | null
  point: DocumentPointerClientPoint
  currentRenderGeneration: number
  currentSourceRevision: number
  hasSelectedSourceRange: boolean
}): DocumentPointerEndAction {
  if (!anchor) {
    return 'ignore'
  }

  if (currentSourceRevision !== anchor.sourceRevision) {
    return 'ignore'
  }

  const isDrag = isDocumentDragPastClickTolerance(anchor, point)
  if (!isDrag) {
    return point.shiftKey && hasSelectedSourceRange ? 'shift-click' : 'click'
  }

  return currentRenderGeneration === anchor.renderGeneration ? 'drag' : 'ignore'
}
