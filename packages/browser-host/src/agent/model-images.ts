import type { ChatMessage } from './protocol'

// Page images are useful visual evidence, but sending editor-resolution PNGs to
// a model repeatedly can dominate the context. Keep enough pixels for layout,
// typography, and overflow checks while bounding transport work. The original
// renderer output remains the durable/UI evidence; this limit applies only to
// the model projection.
/** Default visual evidence budget for an ordinary page inspection. */
export const MAX_MODEL_IMAGE_PIXELS = 200_000
/** Explicit high-PPI requests get more pixels, but remain bounded. */
export const HIGH_DETAIL_MODEL_IMAGE_PIXELS = 400_000
const MIN_RESIZE_BYTES = 120_000
const JPEG_QUALITY = 0.55

export async function downsampleAgentImages(messages: ChatMessage[]): Promise<ChatMessage[]> {
  let changed = false
  const result = await Promise.all(messages.map(async (message, index) => {
    if (message.role !== 'user' || typeof message.content === 'string') return message
    const maxPixels = modelImagePixelBudget(messages, index)
    const content = await Promise.all(message.content.map(async (part) => {
      if (part.type !== 'image_url') return part
      const url = await downsampleDataUrl(part.image_url.url, maxPixels)
      if (url === part.image_url.url) return part
      changed = true
      return { ...part, image_url: { ...part.image_url, url } }
    }))
    return { ...message, content }
  }))
  return changed ? result : messages
}

async function downsampleDataUrl(url: string, maxPixels: number): Promise<string> {
  if (!url.startsWith('data:image/') || url.length < MIN_RESIZE_BYTES) return url
  const comma = url.indexOf(',')
  if (comma < 0 || !url.slice(0, comma).includes(';base64')) return url
  const mime = url.slice(5, url.indexOf(';', 5))
  if (!mime.startsWith('image/')) return url
  if (typeof Blob === 'undefined' || typeof createImageBitmap !== 'function') return url
  try {
    const bytes = decodeBase64(url.slice(comma + 1))
    const ownedBytes = new Uint8Array(bytes.length)
    ownedBytes.set(bytes)
    const bitmap = await createImageBitmap(new Blob([ownedBytes.buffer], { type: mime }))
    try {
      const scale = Math.min(1, Math.sqrt(maxPixels / (bitmap.width * bitmap.height)))
      if (scale >= 1 && mime !== 'image/png') return url
      const width = Math.max(1, Math.round(bitmap.width * scale))
      const height = Math.max(1, Math.round(bitmap.height * scale))
      const canvas = createCanvas(width, height)
      if (!canvas) return url
      const context = canvas.getContext('2d') as
        CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
      if (!context) return url
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, width, height)
      // Most render.page images are opaque paper. JPEG is substantially
      // smaller for those images, while transparent diagrams keep PNG so the
      // model does not lose meaningful pixels against an invented background.
      const outputType = hasOpaqueSample(context, width, height)
        ? 'image/jpeg'
        : 'image/png'
      const output = await canvasBlob(canvas, outputType)
      if (!output) return url
      const encoded = encodeBase64(new Uint8Array(await output.arrayBuffer()))
      const candidate = `data:${outputType};base64,${encoded}`
      // Encoding support differs across browsers. Never replace a valid
      // image with a larger or empty projection when a codec falls back.
      return candidate.length < url.length ? candidate : url
    } finally {
      bitmap.close()
    }
  } catch {
    // A model projection must never make an otherwise valid tool result fail.
    return url
  }
}

function modelImagePixelBudget(messages: ChatMessage[], imageMessageIndex: number): number {
  const previous = messages[imageMessageIndex - 1]
  if (previous?.role === 'tool') {
    const match = /\bat\s+(\d+)\s+PPI\b/u.exec(previous.content)
    if (match && Number(match[1]) >= 120) return HIGH_DETAIL_MODEL_IMAGE_PIXELS
  }
  return MAX_MODEL_IMAGE_PIXELS
}

function createCanvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas
  }
  return null
}

function canvasBlob(
  canvas: OffscreenCanvas | HTMLCanvasElement,
  type: 'image/jpeg' | 'image/png'
): Promise<Blob | null> {
  if ('convertToBlob' in canvas) {
    return canvas.convertToBlob({ type, ...(type === 'image/jpeg' ? { quality: JPEG_QUALITY } : {}) })
  }
  return new Promise((resolve) => (canvas as HTMLCanvasElement).toBlob(
    resolve,
    type,
    type === 'image/jpeg' ? JPEG_QUALITY : undefined
  ))
}

function hasOpaqueSample(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number
): boolean {
  try {
    const pixels = context.getImageData(0, 0, width, height).data
    // Sampling keeps this check cheap for the largest allowed canvas while
    // still catching transparent borders and overlays.
    const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 4_096)))
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        if (pixels[(y * width + x) * 4 + 3] < 250) return false
      }
    }
    return true
  } catch {
    // If a browser disallows pixel reads, retain lossless PNG semantics.
    return false
  }
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  }
  return btoa(binary)
}
