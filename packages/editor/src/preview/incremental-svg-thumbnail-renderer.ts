import {
  RenderPageImageOptions,
  type RenderSession,
  type TypstRenderer
} from '@myriaddreamin/typst-ts-renderer'

export interface IncrementalSvgThumbnailRequest {
  sourceRevision: number
  pageIndex: number
  pixelPerPt: number
}

export interface IncrementalSvgThumbnailPage {
  sourceRevision: number
  pageIndex: number
  pageSize: {
    width: number
    height: number
  }
  pixelWidth: number
  pixelHeight: number
  png: Blob
}

interface PreparedIncrementalSvgThumbnail {
  canvas: HTMLCanvasElement
  pageSize: IncrementalSvgThumbnailPage['pageSize']
}

export async function renderIncrementalSvgThumbnailToCanvas({
  pageIndex,
  pixelPerPt,
  renderer,
  session
}: {
  pageIndex: number
  pixelPerPt: number
  renderer: TypstRenderer
  session: RenderSession
}): Promise<PreparedIncrementalSvgThumbnail | null> {
  const pagesInfo = session.pages_info
  let pageInfo: ReturnType<typeof pagesInfo.page> | null = null
  try {
    if (pageIndex >= pagesInfo.page_count) return null
    pageInfo = pagesInfo.page(pageIndex)
    const pageSize = {
      width: pageInfo.width_pt,
      height: pageInfo.height_pt
    }
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(pageSize.width * pixelPerPt))
    canvas.height = Math.max(1, Math.round(pageSize.height * pixelPerPt))
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('Incremental renderer could not create a thumbnail canvas context')
    }
    const options = new RenderPageImageOptions()
    options.page_off = pageInfo.page_off
    options.pixel_per_pt = pixelPerPt
    options.background_color = '#ffffff'
    await renderer.render_page_to_canvas(session, context, options)
    return { canvas, pageSize }
  } finally {
    pageInfo?.free?.()
    pagesInfo.free?.()
  }
}

export async function encodeIncrementalSvgThumbnail({
  pageIndex,
  prepared,
  sourceRevision
}: {
  pageIndex: number
  prepared: PreparedIncrementalSvgThumbnail
  sourceRevision: number
}): Promise<IncrementalSvgThumbnailPage> {
  const { canvas, pageSize } = prepared
  try {
    const pixelWidth = canvas.width
    const pixelHeight = canvas.height
    const png = await canvasToPngBlob(canvas)
    return {
      sourceRevision,
      pageIndex,
      pageSize,
      pixelWidth,
      pixelHeight,
      png
    }
  } finally {
    canvas.width = 1
    canvas.height = 1
  }
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Incremental renderer did not encode the thumbnail canvas'))
    }, 'image/png')
  })
}
