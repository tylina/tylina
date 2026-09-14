import type { PDFPageProxy } from 'pdfjs-dist'

import type { PdfOcrImage } from './pdf-ocr'

const PDF_POINTS_PER_INCH = 72
const MAX_PAGE_PIXELS = 12_000_000

interface NodeCanvasLike {
  width: number
  height: number
  getContext(type: '2d'): unknown
  toBuffer(mimeType: 'image/png'): Uint8Array
}

export interface PdfRasterizedPage {
  image: PdfOcrImage
  effectivePpi: number
  pixels: number
  dispose(): void
}

export async function rasterizePdfPage(
  page: PDFPageProxy,
  requestedPpi: number
): Promise<PdfRasterizedPage> {
  const baseViewport = page.getViewport({ scale: 1 })
  const requestedScale = requestedPpi / PDF_POINTS_PER_INCH
  const requestedPixels = baseViewport.width * requestedScale * baseViewport.height * requestedScale
  const scale = requestedPixels > MAX_PAGE_PIXELS
    ? requestedScale * Math.sqrt(MAX_PAGE_PIXELS / requestedPixels)
    : requestedScale
  const viewport = page.getViewport({ scale })
  const width = Math.max(1, Math.ceil(viewport.width))
  const height = Math.max(1, Math.ceil(viewport.height))
  const canvas = await createCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Unable to create a 2D canvas for PDF OCR')
  await page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    viewport,
    background: '#ffffff'
  }).promise

  if (isOffscreenCanvas(canvas)) {
    return {
      image: canvas,
      effectivePpi: scale * PDF_POINTS_PER_INCH,
      pixels: width * height,
      dispose() {
        canvas.width = 1
        canvas.height = 1
      }
    }
  }

  const encoded = canvas.toBuffer('image/png')
  const image = new Uint8Array(encoded.byteLength)
  image.set(encoded)
  return {
    image,
    effectivePpi: scale * PDF_POINTS_PER_INCH,
    pixels: width * height,
    dispose() {
      canvas.width = 1
      canvas.height = 1
    }
  }
}

function isOffscreenCanvas(canvas: OffscreenCanvas | NodeCanvasLike): canvas is OffscreenCanvas {
  return typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas
}

async function createCanvas(width: number, height: number): Promise<OffscreenCanvas | NodeCanvasLike> {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  if (typeof process !== 'undefined' && process.versions?.node) {
    const moduleName = '@napi-rs/canvas'
    const canvas = await import(/* @vite-ignore */ moduleName) as {
      createCanvas(width: number, height: number): NodeCanvasLike
    }
    return canvas.createCanvas(width, height)
  }
  throw new Error('PDF OCR requires OffscreenCanvas in this browser')
}
