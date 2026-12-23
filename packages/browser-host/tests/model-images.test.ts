import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ChatMessage } from '@tylina/agent-harness/protocol'
import { downsampleAgentImages, MAX_MODEL_IMAGE_PIXELS } from '@tylina/agent-harness/model-images'

const source = (mime = 'image/png'): string =>
  `data:${mime};base64,${btoa('x'.repeat(180_000))}`

class FakeCanvas {
  constructor(readonly width: number, readonly height: number) {}
  getContext() {
    return {
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
      drawImage: vi.fn(),
      getImageData: () => ({ data: new Uint8ClampedArray(this.width * this.height * 4).fill(255) })
    }
  }
  async convertToBlob() { return new Blob(['compressed']) }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('model image projection', () => {
  test('compresses opaque render PNGs without changing durable messages', async () => {
    vi.stubGlobal('OffscreenCanvas', FakeCanvas)
    vi.stubGlobal('createImageBitmap', async () => ({
      width: 1_000,
      height: 1_000,
      close: vi.fn()
    }))
    const original = source()
    const messages: ChatMessage[] = [{ role: 'user', content: [
      { type: 'image_url', image_url: { url: original } }
    ] }]

    const projected = await downsampleAgentImages(messages)
    expect(projected).not.toBe(messages)
    expect(projected[0]?.role === 'user' && typeof projected[0].content !== 'string'
      ? projected[0].content[0]
      : null).toMatchObject({ image_url: { url: expect.stringMatching(/^data:image\/jpeg;base64,/) } })
    expect(messages[0]).toMatchObject({ content: [{ image_url: { url: original } }] })
    expect(MAX_MODEL_IMAGE_PIXELS).toBeLessThan(1_000_000)
  })

  test('keeps transparent images lossless when JPEG would invent a background', async () => {
    vi.stubGlobal('OffscreenCanvas', class extends FakeCanvas {
      override getContext() {
        return {
          imageSmoothingEnabled: false,
          imageSmoothingQuality: 'low',
          drawImage: vi.fn(),
          getImageData: () => ({
            data: new Uint8ClampedArray(this.width * this.height * 4)
          })
        }
      }
    })
    vi.stubGlobal('createImageBitmap', async () => ({
      width: 1_000,
      height: 1_000,
      close: vi.fn()
    }))
    const original = source()
    const messages: ChatMessage[] = [{ role: 'user', content: [
      { type: 'image_url', image_url: { url: original } }
    ] }]
    const projected = await downsampleAgentImages(messages)
    const part = projected[0]
    expect(part?.role === 'user' && typeof part.content !== 'string'
      ? part.content[0]
      : null).toMatchObject({ image_url: { url: expect.stringMatching(/^data:image\/png;base64,/) } })
  })

  test('honors an explicit high-PPI render request with the larger model budget', async () => {
    const areas: number[] = []
    vi.stubGlobal('OffscreenCanvas', class extends FakeCanvas {
      constructor(width: number, height: number) {
        super(width, height)
        areas.push(width * height)
      }
    })
    vi.stubGlobal('createImageBitmap', async () => ({
      width: 2_000,
      height: 2_000,
      close: vi.fn()
    }))
    const messages: ChatMessage[] = [
      { role: 'tool', tool_call_id: 'render', content: 'Rendered page 1 at 144 PPI.' },
      { role: 'user', content: [{ type: 'image_url', image_url: { url: source() } }] }
    ]
    await downsampleAgentImages(messages)
    expect(areas[0]).toBeGreaterThan(MAX_MODEL_IMAGE_PIXELS)
  })
})
