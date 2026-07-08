export interface DocumentScrollViewport {
  scrollLeft: number
  scrollTop: number
  clientWidth: number
  clientHeight: number
}

export interface DocumentScrollTarget {
  left: number
  top: number
  width: number
  height: number
}

export interface DocumentScrollAdjustmentInput {
  viewport: DocumentScrollViewport
  target: DocumentScrollTarget
  marginPx: number
}

export interface DocumentClientRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface DocumentScrollTargetFromClientRectsInput {
  viewport: DocumentScrollViewport
  viewportRect: DocumentClientRect
  targetRects: DocumentClientRect[]
}

export interface DocumentScrollTargetRectsInput<Rect> {
  sourceLensRects: Rect[]
  caretRects: Rect[]
  selectionRects: Rect[]
}

export interface DocumentScrollAdjustment {
  scrollLeft: number
  scrollTop: number
}

export function createDocumentScrollAdjustment(
  input: DocumentScrollAdjustmentInput
): DocumentScrollAdjustment | null {
  const marginPx = Math.max(0, input.marginPx)
  const nextScrollLeft = createAxisScrollAdjustment({
    scrollStart: input.viewport.scrollLeft,
    viewportLength: input.viewport.clientWidth,
    targetStart: input.target.left,
    targetLength: input.target.width,
    marginPx
  })
  const nextScrollTop = createAxisScrollAdjustment({
    scrollStart: input.viewport.scrollTop,
    viewportLength: input.viewport.clientHeight,
    targetStart: input.target.top,
    targetLength: input.target.height,
    marginPx
  })

  if (
    nextScrollLeft === input.viewport.scrollLeft &&
    nextScrollTop === input.viewport.scrollTop
  ) {
    return null
  }

  return {
    scrollLeft: nextScrollLeft,
    scrollTop: nextScrollTop
  }
}

export function createDocumentScrollTargetFromClientRects({
  viewport,
  viewportRect,
  targetRects
}: DocumentScrollTargetFromClientRectsInput): DocumentScrollTarget | null {
  if (targetRects.length === 0) {
    return null
  }

  const targetLeft = Math.min(...targetRects.map((rect) => rect.left))
  const targetTop = Math.min(...targetRects.map((rect) => rect.top))
  const targetRight = Math.max(...targetRects.map((rect) => rect.right))
  const targetBottom = Math.max(...targetRects.map((rect) => rect.bottom))

  return {
    left: targetLeft - viewportRect.left + viewport.scrollLeft,
    top: targetTop - viewportRect.top + viewport.scrollTop,
    width: targetRight - targetLeft,
    height: targetBottom - targetTop
  }
}

export function queryDocumentScrollTargetRects(documentSurface: HTMLElement): DOMRect[] {
  const sourceLensRects = queryVisibleElementClientRects(
    documentSurface,
    '[data-testid="source-lens"]'
  )
  const caretRects = queryVisibleElementClientRects(documentSurface, '[data-testid="source-caret"]')
  const selectionRects = queryVisibleElementClientRects(
    documentSurface,
    '[data-testid="source-selection-box"]'
  )

  return selectDocumentScrollTargetRects({
    sourceLensRects,
    caretRects,
    selectionRects
  })
}

export function selectDocumentScrollTargetRects<Rect>({
  sourceLensRects,
  caretRects,
  selectionRects
}: DocumentScrollTargetRectsInput<Rect>): Rect[] {
  if (sourceLensRects.length > 0) {
    return [sourceLensRects[0]]
  }
  if (caretRects.length > 0) {
    return [caretRects[0]]
  }
  if (selectionRects.length > 0) {
    return [selectionRects[0]]
  }
  return []
}

function createAxisScrollAdjustment({
  scrollStart,
  viewportLength,
  targetStart,
  targetLength,
  marginPx
}: {
  scrollStart: number
  viewportLength: number
  targetStart: number
  targetLength: number
  marginPx: number
}): number {
  const targetEnd = targetStart + targetLength
  const visibleStart = scrollStart + marginPx
  const visibleEnd = scrollStart + viewportLength - marginPx

  if (targetStart < visibleStart) {
    return Math.max(0, targetStart - marginPx)
  }

  if (targetEnd > visibleEnd) {
    return Math.max(0, targetEnd + marginPx - viewportLength)
  }

  return scrollStart
}

function queryVisibleElementClientRects(root: HTMLElement, selector: string): DOMRect[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector))
    .map((element) => element.getBoundingClientRect())
    .filter((rect) => rect.width > 0 || rect.height > 0)
}
