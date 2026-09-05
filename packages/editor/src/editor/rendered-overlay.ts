import type { PagePoint } from '@tylina/document-intelligence'
import type { RenderedPosition } from '@tylina/editor-host/document-intelligence'

const SOURCE_LENS_EDGE_FLIP_RATIO = 0.75

export interface PageRect {
  left: number
  top: number
  width: number
  height: number
}

export interface PageOverlayPoint {
  leftPercent: number
  topPercent: number
}

export type SourceLensHorizontalPlacement = 'right' | 'left'
export type SourceLensVerticalPlacement = 'below' | 'above'

export interface SourceLensOverlayAnchor extends PageOverlayPoint {
  horizontalPlacement: SourceLensHorizontalPlacement
  verticalPlacement: SourceLensVerticalPlacement
}

export interface PageOverlayCaretBox {
  leftPercent: number
  topPercent: number
  heightPercent: number
}

export interface RenderedSelectionBox {
  pageIndex: number
  x: number
  y: number
  width: number
  height: number
}

export interface PageOverlaySelectionBox {
  leftPercent: number
  topPercent: number
  widthPercent: number
  heightPercent: number
}

export function createPagePointFromClientPoint({
  clientPoint,
  pageRect,
  pageSize
}: {
  clientPoint: PagePoint
  pageRect: PageRect
  pageSize: {
    width: number
    height: number
  }
}): PagePoint {
  return {
    x: ((clientPoint.x - pageRect.left) / pageRect.width) * pageSize.width,
    y: ((clientPoint.y - pageRect.top) / pageRect.height) * pageSize.height
  }
}

export function createPageOverlayPoint({
  pagePoint,
  pageSize
}: {
  pagePoint: PagePoint
  pageSize: {
    width: number
    height: number
  }
}): PageOverlayPoint {
  return {
    leftPercent: (pagePoint.x / pageSize.width) * 100,
    topPercent: (pagePoint.y / pageSize.height) * 100
  }
}

export function createPageOverlayCaretBox({
  position,
  pageSize
}: {
  position: RenderedPosition
  pageSize: {
    width: number
    height: number
  }
}): PageOverlayCaretBox {
  return {
    leftPercent: (position.x / pageSize.width) * 100,
    topPercent: ((position.y - position.height) / pageSize.height) * 100,
    heightPercent: (position.height / pageSize.height) * 100
  }
}

export function createRenderedSelectionBoxes({
  startPositions,
  endPositions
}: {
  startPositions: RenderedPosition[]
  endPositions: RenderedPosition[]
}): RenderedSelectionBox[] {
  const boxes: RenderedSelectionBox[] = []

  for (const startPosition of startPositions) {
    const endPosition = endPositions.find(
      (candidate) => candidate.pageIndex === startPosition.pageIndex
    )
    if (!endPosition) {
      continue
    }

    const left = Math.min(startPosition.x, endPosition.x)
    const right = Math.max(startPosition.x, endPosition.x)
    const height = Math.max(startPosition.height, endPosition.height)

    boxes.push({
      pageIndex: startPosition.pageIndex,
      x: left,
      y: Math.max(startPosition.y, endPosition.y),
      width: Math.max(2, right - left),
      height
    })
  }

  return boxes
}

export function createPageOverlaySelectionBox({
  box,
  pageSize
}: {
  box: RenderedSelectionBox
  pageSize: {
    width: number
    height: number
  }
}): PageOverlaySelectionBox {
  return {
    leftPercent: (box.x / pageSize.width) * 100,
    topPercent: ((box.y - box.height) / pageSize.height) * 100,
    widthPercent: (box.width / pageSize.width) * 100,
    heightPercent: (box.height / pageSize.height) * 100
  }
}

export function createSourceLensOverlayAnchor({
  box,
  pageSize
}: {
  box: RenderedSelectionBox
  pageSize: {
    width: number
    height: number
  }
}): SourceLensOverlayAnchor {
  const selectionLeft = box.x
  const selectionRight = box.x + box.width
  const selectionTop = box.y - box.height
  const selectionBottom = box.y
  const horizontalPlacement =
    selectionRight / pageSize.width > SOURCE_LENS_EDGE_FLIP_RATIO ? 'left' : 'right'
  const verticalPlacement =
    box.y / pageSize.height > SOURCE_LENS_EDGE_FLIP_RATIO ? 'above' : 'below'

  return {
    leftPercent:
      horizontalPlacement === 'right'
        ? (selectionRight / pageSize.width) * 100
        : (selectionLeft / pageSize.width) * 100,
    topPercent:
      verticalPlacement === 'below'
        ? (selectionBottom / pageSize.height) * 100
        : (selectionTop / pageSize.height) * 100,
    horizontalPlacement,
    verticalPlacement
  }
}
