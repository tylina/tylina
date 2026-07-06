import type { EditorState } from './editor-state'

export const SOURCE_LENS_DOCUMENT_MARGIN_PX = 8
export const SOURCE_LENS_DOCUMENT_GAP_PX = 8
export const SOURCE_LENS_ACTION_GAP_PX = 6
export const SOURCE_LENS_MAX_VISIBLE_ROWS = 14
export const SOURCE_LENS_MAX_HEIGHT_PX = 360

export interface SourceLensEditorLayoutInput {
  pageRect: { width: number; height: number }
  documentViewportRect?: { x: number; y: number; width: number; height: number }
  pageSize: { width: number; height: number }
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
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
  verticalPlacement: 'above' | 'below'
}

export interface SourceLensEditorSizingInput {
  value: string
  compileError: string | null
}

export interface SourceLensEditorSizing {
  rowCount: number
  widthCh: number
  size: 'inline' | 'block'
}

interface SourceLensVerticalCandidate {
  placement: SourceLensEditorLayout['verticalPlacement']
  preferredTopPx: number
  topPx: number
  overlapPx: number
  availableGapPx: number
}

export function createSourceLensEditorLayout({
  pageRect,
  documentViewportRect,
  pageSize,
  anchorBox,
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
  const viewportLeft = clamp(documentViewportRect?.x ?? 0, 0, pageWidth)
  const viewportTop = clamp(documentViewportRect?.y ?? 0, 0, pageHeight)
  const viewportRight = clamp(
    viewportLeft + Math.max(1, documentViewportRect?.width ?? pageWidth),
    viewportLeft,
    pageWidth
  )
  const viewportBottom = clamp(
    viewportTop + Math.max(1, documentViewportRect?.height ?? pageHeight),
    viewportTop,
    pageHeight
  )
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
  const selectionTop = (anchorBox.y - anchorBox.height) * scaleY
  const selectionBottom = anchorBox.y * scaleY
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
    verticalPlacement: verticalCandidate.placement
  }
}

export function createSourceLensEditorSizing({
  value,
  compileError
}: SourceLensEditorSizingInput): SourceLensEditorSizing {
  const lines = value.split('\n')
  const rowCount = Math.min(
    SOURCE_LENS_MAX_VISIBLE_ROWS,
    Math.max(1, lines.length)
  )
  const longestLineLength = Math.max(1, ...lines.map((line) => line.length))
  const widthCh = Math.min(58, Math.max(12, longestLineLength + 2))

  return {
    rowCount,
    widthCh,
    size: rowCount === 1 && !compileError ? 'inline' : 'block'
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
    preferredTopPx: selectionTop - gap - height,
    availableGapPx: selectionTop - viewportTop,
    viewportTop,
    viewportBottom,
    margin,
    height,
    selectionTop,
    selectionBottom
  })
  const below = createSourceLensVerticalCandidate({
    placement: 'below',
    preferredTopPx: selectionBottom + gap,
    availableGapPx: viewportBottom - selectionBottom,
    viewportTop,
    viewportBottom,
    margin,
    height,
    selectionTop,
    selectionBottom
  })

  if (above.overlapPx === 0 && below.overlapPx !== 0) {
    return above
  }
  if (below.overlapPx === 0 && above.overlapPx !== 0) {
    return below
  }
  if (above.overlapPx !== below.overlapPx) {
    return above.overlapPx < below.overlapPx ? above : below
  }
  if (above.overlapPx === 0) {
    return above
  }

  return above.availableGapPx >= below.availableGapPx ? above : below
}

function createSourceLensVerticalCandidate({
  placement,
  preferredTopPx,
  availableGapPx,
  viewportTop,
  viewportBottom,
  margin,
  height,
  selectionTop,
  selectionBottom
}: {
  placement: SourceLensEditorLayout['verticalPlacement']
  preferredTopPx: number
  availableGapPx: number
  viewportTop: number
  viewportBottom: number
  margin: number
  height: number
  selectionTop: number
  selectionBottom: number
}): SourceLensVerticalCandidate {
  const topPx = clamp(preferredTopPx, viewportTop + margin, viewportBottom - margin - height)

  return {
    placement,
    preferredTopPx,
    topPx,
    availableGapPx,
    overlapPx: getIntervalOverlapPx(topPx, topPx + height, selectionTop, selectionBottom)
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
