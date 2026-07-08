export const typstSvgPageGapPt = 5

export interface PreviewGeometryPage {
  pageSize: {
    width: number
    height: number
  }
  pageOffset?: {
    x: number
    y: number
  } | null
}

export interface TypstPreviewDocumentSize {
  width: number
  height: number
}

export interface TypstPreviewStackStyle {
  aspectRatio: string
}

export interface TypstPageOverlayStyle {
  height: string
  left: string
  top: string
  width: string
}

export function createTypstPreviewDocumentSize(
  svgPages: PreviewGeometryPage[]
): TypstPreviewDocumentSize | null {
  if (svgPages.length === 0) {
    return null
  }

  return svgPages.reduce(
    (documentSize, page) => {
      const pageOffset = getRenderedSvgPageOffset(page)

      return {
        width: Math.max(documentSize.width, pageOffset.x + page.pageSize.width, 1),
        height: Math.max(documentSize.height, pageOffset.y + page.pageSize.height, 1)
      }
    },
    { width: 1, height: 1 }
  )
}

export function createTypstPreviewStackStyle(
  documentSize: TypstPreviewDocumentSize | null
): TypstPreviewStackStyle | undefined {
  return documentSize
    ? { aspectRatio: `${documentSize.width} / ${documentSize.height}` }
    : undefined
}

export function createTypstPageOverlayStyle({
  page,
  documentSize
}: {
  page: PreviewGeometryPage
  documentSize: TypstPreviewDocumentSize
}): TypstPageOverlayStyle {
  const pageOffset = getRenderedSvgPageOffset(page)

  return {
    height: `${(page.pageSize.height / documentSize.height) * 100}%`,
    left: `${(pageOffset.x / documentSize.width) * 100}%`,
    top: `${(pageOffset.y / documentSize.height) * 100}%`,
    width: `${(page.pageSize.width / documentSize.width) * 100}%`
  }
}

export function getRenderedSvgPageOffset(
  page: Pick<PreviewGeometryPage, 'pageOffset'>
): { x: number; y: number } {
  return page.pageOffset ? { ...page.pageOffset } : { x: 0, y: 0 }
}
