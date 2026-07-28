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
  alignment?: DocumentScrollAlignment
}

export type DocumentScrollAlignment = 'nearest' | 'center'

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

export interface DocumentScrollAdjustment {
  scrollLeft: number
  scrollTop: number
}

export function createDocumentScrollAdjustment(
  input: DocumentScrollAdjustmentInput
): DocumentScrollAdjustment | null {
  const marginPx = Math.max(0, input.marginPx)
  const nextScrollLeft = 0
  const nextScrollTop = input.alignment === 'center'
    ? Math.max(
        0,
        input.target.top + input.target.height / 2 - input.viewport.clientHeight / 2
      )
    : createAxisScrollAdjustment({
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

export function doesDocumentScrollTargetIntersectViewport({
  viewport,
  target
}: {
  viewport: DocumentScrollViewport
  target: DocumentScrollTarget
}): boolean {
  const viewportEnd = viewport.scrollTop + viewport.clientHeight
  const targetEnd = target.top + target.height
  return target.height > 0
    ? targetEnd > viewport.scrollTop && target.top < viewportEnd
    : target.top >= viewport.scrollTop && target.top <= viewportEnd
}

export function queryDocumentScrollTargetRects(documentSurface: HTMLElement): DOMRect[] {
  const sourceLens = documentSurface.querySelector<HTMLElement>(
    '[data-testid="source-lens"][data-source-lens-measured="true"]'
  )
  if (sourceLens) {
    return [sourceLens.getBoundingClientRect()]
  }

  const activeFindMatch = documentSurface.querySelector<HTMLElement>(
    '[data-testid="document-find-box"][data-active="true"]'
  )
  if (activeFindMatch) {
    return [activeFindMatch.getBoundingClientRect()]
  }

  const externalEditRects = queryVisibleElementClientRects(
    documentSurface,
    '[data-testid="external-edit-transition-box"]'
  )
  if (externalEditRects.length > 0) {
    return externalEditRects
  }

  const primaryCaret = documentSurface.querySelector<HTMLElement>(
    '[data-testid="source-caret"][data-primary="true"]'
  )
  if (primaryCaret) {
    const primaryCaretRect = primaryCaret.getBoundingClientRect()
    if (primaryCaretRect.width > 0 || primaryCaretRect.height > 0) {
      return [primaryCaretRect]
    }
  }

  const caretRects = queryVisibleElementClientRects(
    documentSurface,
    '[data-testid="source-caret"]'
  )
  if (caretRects.length > 0) {
    return caretRects
  }

  const primarySelection = documentSurface.querySelector<HTMLElement>(
    '[data-testid="source-selection-box"][data-primary="true"]'
  )
  if (primarySelection) {
    const primarySelectionRect = primarySelection.getBoundingClientRect()
    if (primarySelectionRect.width > 0 || primarySelectionRect.height > 0) {
      return [primarySelectionRect]
    }
  }

  return queryVisibleElementClientRects(
    documentSurface,
    '[data-testid="source-selection-box"]'
  )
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
