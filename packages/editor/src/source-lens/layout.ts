import type { EditorState } from '../editor/state'

export const SOURCE_LENS_DOCUMENT_MARGIN_PX = 8
export const SOURCE_LENS_DOCUMENT_GAP_PX = 8
export const SOURCE_LENS_ACTION_GAP_PX = 6
const SOURCE_LENS_MIN_VISIBLE_HEIGHT_PX = 36
export const SOURCE_LENS_MAX_VISIBLE_ROWS = 28
export const SOURCE_LENS_MAX_HEIGHT_PX = 560
export const SOURCE_LENS_EDITOR_LINE_HEIGHT_PX = 18
export const SOURCE_LENS_EDITOR_VERTICAL_PADDING_PX = 3
const SOURCE_LENS_EDITOR_HEIGHT_SLACK_PX = 2
export const SOURCE_LENS_EDITOR_MIN_HEIGHT_PX = 26
export const SOURCE_LENS_MIN_WIDTH_PX = 180

export type SourceLensResizeEdge = 'north' | 'east' | 'south' | 'west'

export interface SourceLensResizedSize {
  widthPx: number
  editorHeightPx: number
}

export interface SourceLensResizeFrame extends SourceLensResizedSize {
  leftPx: number
  topPx: number
}

export interface SourceLensResizeBounds {
  leftPx: number
  topPx: number
  rightPx: number
  bottomPx: number
}

export interface SourceLensEditorLayoutInput {
  pageRect: { width: number; height: number }
  documentViewportRect?: { x: number; y: number; width: number; height: number }
  pageSize: { width: number; height: number }
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  avoidanceBoxes?: EditorState['selectedRenderedSelectionBoxes']
  lensSize: { width: number; height: number }
  actionRailSize?: { width: number; height: number }
  marginPx: number
  gapPx: number
  actionGapPx?: number
}

export interface SourceLensEditorLayout {
  leftPx: number
  topPx: number
  widthPx: number
  maxWidthPx: number
  maxHeightPx: number
  verticalPlacement: 'above' | 'below'
}

export interface SourceLensEditorSizingInput {
  value: string
}

export interface SourceLensEditorSizing {
  rowCount: number
  widthCh: number
  size: 'inline' | 'block'
}

interface SourceLensVerticalCandidate {
  placement: SourceLensEditorLayout['verticalPlacement']
  topPx: number
  maxHeightPx: number
  heightPx: number
  overlapPx: number
  availableHeightPx: number
  isViable: boolean
}

export function createSourceLensEditorLayout({
  pageRect,
  documentViewportRect,
  pageSize,
  anchorBox,
  avoidanceBoxes,
  lensSize,
  actionRailSize,
  marginPx,
  gapPx,
  actionGapPx = SOURCE_LENS_ACTION_GAP_PX
}: SourceLensEditorLayoutInput): SourceLensEditorLayout {
  const margin = Math.max(0, marginPx)
  const gap = Math.max(0, gapPx)
  const pageWidth = Math.max(1, pageRect.width)
  const pageHeight = Math.max(1, pageRect.height)
  const viewportLeft = documentViewportRect?.x ?? 0
  const viewportTop = documentViewportRect?.y ?? 0
  const viewportRight = viewportLeft + Math.max(1, documentViewportRect?.width ?? pageWidth)
  const viewportBottom = viewportTop + Math.max(1, documentViewportRect?.height ?? pageHeight)
  const actionRailWidth = Math.max(0, actionRailSize?.width ?? 0)
  const actionRailHeight = Math.max(0, actionRailSize?.height ?? 0)
  const actionGap = actionRailWidth > 0 ? Math.max(0, actionGapPx) : 0
  const maxWidth = Math.max(
    1,
    viewportRight - viewportLeft - margin * 2 - actionRailWidth - actionGap
  )
  const width = Math.min(Math.max(1, lensSize.width), maxWidth)
  const height = Math.max(1, lensSize.height, actionRailHeight)
  const scaleX = pageWidth / Math.max(1, pageSize.width)
  const scaleY = pageHeight / Math.max(1, pageSize.height)
  const selectionLeft = anchorBox.x * scaleX
  const selectionRight = (anchorBox.x + anchorBox.width) * scaleX
  const verticalAvoidanceBoxes = avoidanceBoxes ?? []
  const visibleAvoidanceBoxes = verticalAvoidanceBoxes.filter((box) => {
    const boxTop = (box.y - box.height) * scaleY
    const boxBottom = box.y * scaleY
    return boxBottom >= viewportTop && boxTop <= viewportBottom
  })
  const selectionBoundsBoxes =
    visibleAvoidanceBoxes.length > 0 ? visibleAvoidanceBoxes : [anchorBox]
  const selectionTop =
    Math.min(...selectionBoundsBoxes.map((box) => box.y - box.height)) * scaleY
  const selectionBottom = Math.max(...selectionBoundsBoxes.map((box) => box.y)) * scaleY
  const preferredLeft = selectionLeft
  const visualWidth = width + actionGap + actionRailWidth
  const left = clamp(preferredLeft, viewportLeft + margin, viewportRight - margin - visualWidth)
  const verticalCandidate = chooseSourceLensVerticalCandidate({
    viewportTop,
    viewportBottom,
    margin,
    gap,
    height,
    selectionTop,
    selectionBottom
  })

  return {
    leftPx: left,
    topPx: verticalCandidate.topPx,
    widthPx: width,
    maxWidthPx: maxWidth,
    maxHeightPx: verticalCandidate.maxHeightPx,
    verticalPlacement: verticalCandidate.placement
  }
}

export function createSourceLensEditorSizing({
  value
}: SourceLensEditorSizingInput): SourceLensEditorSizing {
  const lines = value.split('\n')
  const longestLineLength = Math.max(1, ...lines.map((line) => line.length))
  const widthCh = Math.min(58, Math.max(12, longestLineLength + 2))
  const rowCount = Math.min(
    SOURCE_LENS_MAX_VISIBLE_ROWS,
    Math.max(
      1,
      lines.reduce(
        (count, line) => count + Math.max(1, Math.ceil(Math.max(1, line.length) / widthCh)),
        0
      )
    )
  )

  return {
    rowCount,
    widthCh,
    size: rowCount === 1 ? 'inline' : 'block'
  }
}

export function createSourceLensEditorViewportHeight(rowCount: number): number {
  return Math.max(
    SOURCE_LENS_EDITOR_MIN_HEIGHT_PX,
    Math.max(1, rowCount) * SOURCE_LENS_EDITOR_LINE_HEIGHT_PX +
      SOURCE_LENS_EDITOR_VERTICAL_PADDING_PX * 2 +
      SOURCE_LENS_EDITOR_HEIGHT_SLACK_PX
  )
}

export function createSourceLensResizedSize({
  edge,
  startWidthPx,
  startEditorHeightPx,
  deltaX,
  deltaY,
  maxWidthPx,
  maxEditorHeightPx
}: {
  edge: SourceLensResizeEdge
  startWidthPx: number
  startEditorHeightPx: number
  deltaX: number
  deltaY: number
  maxWidthPx: number
  maxEditorHeightPx: number
}): SourceLensResizedSize {
  const resizesWidth = edge === 'east' || edge === 'west'
  const resizesHeight = edge === 'north' || edge === 'south'
  const horizontalDirection = edge === 'west' ? -1 : 1
  const verticalDirection = edge === 'north' ? -1 : 1

  return {
    widthPx: resizesWidth
      ? clamp(
          startWidthPx + deltaX * horizontalDirection,
          Math.min(SOURCE_LENS_MIN_WIDTH_PX, maxWidthPx),
          Math.max(1, maxWidthPx)
        )
      : startWidthPx,
    editorHeightPx: resizesHeight
      ? clamp(
          startEditorHeightPx + deltaY * verticalDirection,
          Math.min(SOURCE_LENS_EDITOR_MIN_HEIGHT_PX, maxEditorHeightPx),
          Math.max(1, maxEditorHeightPx)
        )
      : startEditorHeightPx
  }
}

export function createSourceLensResizedFrame({
  edge,
  startFrame,
  deltaX,
  deltaY,
  bounds,
  nonEditorHeightPx
}: {
  edge: SourceLensResizeEdge
  startFrame: SourceLensResizeFrame
  deltaX: number
  deltaY: number
  bounds: SourceLensResizeBounds
  nonEditorHeightPx: number
}): SourceLensResizeFrame {
  const fixedRightPx = startFrame.leftPx + startFrame.widthPx
  const fixedBottomPx = startFrame.topPx +
    startFrame.editorHeightPx + Math.max(0, nonEditorHeightPx)
  const maxWidthPx = edge === 'west'
    ? fixedRightPx - bounds.leftPx
    : bounds.rightPx - startFrame.leftPx
  const maxEditorHeightPx = edge === 'north'
    ? fixedBottomPx - bounds.topPx - Math.max(0, nonEditorHeightPx)
    : bounds.bottomPx - startFrame.topPx - Math.max(0, nonEditorHeightPx)
  const resized = createSourceLensResizedSize({
    edge,
    startWidthPx: startFrame.widthPx,
    startEditorHeightPx: startFrame.editorHeightPx,
    deltaX,
    deltaY,
    maxWidthPx,
    maxEditorHeightPx
  })

  return {
    leftPx: edge === 'west'
      ? fixedRightPx - resized.widthPx
      : startFrame.leftPx,
    topPx: edge === 'north'
      ? fixedBottomPx - nonEditorHeightPx - resized.editorHeightPx
      : startFrame.topPx,
    ...resized
  }
}

function chooseSourceLensVerticalCandidate({
  viewportTop,
  viewportBottom,
  margin,
  gap,
  height,
  selectionTop,
  selectionBottom
}: {
  viewportTop: number
  viewportBottom: number
  margin: number
  gap: number
  height: number
  selectionTop: number
  selectionBottom: number
}): SourceLensVerticalCandidate {
  const above = createSourceLensVerticalCandidate({
    placement: 'above',
    viewportTop,
    viewportBottom,
    margin,
    gap,
    height,
    selectionTop,
    selectionBottom
  })
  const below = createSourceLensVerticalCandidate({
    placement: 'below',
    viewportTop,
    viewportBottom,
    margin,
    gap,
    height,
    selectionTop,
    selectionBottom
  })

  if (below.isViable && below.overlapPx === 0) {
    return below
  }
  if (above.isViable && above.overlapPx === 0) {
    return above
  }

  if (above.overlapPx !== below.overlapPx) {
    return above.overlapPx < below.overlapPx ? above : below
  }

  return below.availableHeightPx >= above.availableHeightPx ? below : above
}

function createSourceLensVerticalCandidate({
  placement,
  viewportTop,
  viewportBottom,
  margin,
  gap,
  height,
  selectionTop,
  selectionBottom
}: {
  placement: SourceLensEditorLayout['verticalPlacement']
  viewportTop: number
  viewportBottom: number
  margin: number
  gap: number
  height: number
  selectionTop: number
  selectionBottom: number
}): SourceLensVerticalCandidate {
  const sideTop = placement === 'above' ? viewportTop + margin : selectionBottom + gap
  const sideBottom = placement === 'above' ? selectionTop - gap : viewportBottom - margin
  const availableHeightPx = Math.max(0, sideBottom - sideTop)
  const heightPx = Math.max(1, Math.min(height, Math.max(1, availableHeightPx)))
  const topPx =
    placement === 'above'
      ? Math.max(viewportTop + margin, sideBottom - heightPx)
      : Math.min(sideTop, viewportBottom - margin - heightPx)

  return {
    placement,
    topPx,
    maxHeightPx: Math.max(1, availableHeightPx),
    heightPx,
    availableHeightPx,
    overlapPx: getIntervalOverlapPx(topPx, topPx + heightPx, selectionTop, selectionBottom),
    isViable: availableHeightPx >= SOURCE_LENS_MIN_VISIBLE_HEIGHT_PX
  }
}

function getIntervalOverlapPx(
  firstStart: number,
  firstEnd: number,
  secondStart: number,
  secondEnd: number
): number {
  return Math.max(0, Math.min(firstEnd, secondEnd) - Math.max(firstStart, secondStart))
}

function clamp(value: number, min: number, max: number): number {
  if (max <= min) {
    return min
  }

  return Math.min(Math.max(value, min), max)
}
