// @vitest-environment happy-dom

import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { useDecodedImageSource } from
  '../../../../../packages/editor/src/document/use-decoded-image-source'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
  vi.unstubAllGlobals()
  FakeImage.instances.length = 0
})

describe('decoded thumbnail image source', () => {
  test('recreates a revoked object URL when strict effects restart', async () => {
    const createObjectURL = vi.fn()
      .mockReturnValueOnce('blob:thumbnail-revoked')
      .mockReturnValueOnce('blob:thumbnail-live')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const candidate = new Blob(['thumbnail'], { type: 'image/png' })

    await act(async () => root?.render(
      <StrictMode>
        <Harness candidate={candidate} />
      </StrictMode>
    ))

    expect(createObjectURL).toHaveBeenCalledTimes(2)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:thumbnail-revoked')
    expect(container.querySelector('img')?.src).toContain('thumbnail-live')
  })

  test('keeps the same img and old pixels until a replacement has decoded', async () => {
    vi.stubGlobal('Image', FakeImage)
    const createObjectURL = vi.fn()
      .mockReturnValueOnce('blob:thumbnail-first')
      .mockReturnValueOnce('blob:thumbnail-second')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await render(new Blob(['first'], { type: 'image/png' }))
    const image = container.querySelector('img')!
    expect(image.src).toContain('first')

    await render(new Blob(['second'], { type: 'image/png' }))
    expect(container.querySelector('img')).toBe(image)
    expect(image.src).toContain('first')
    expect(FakeImage.instances).toHaveLength(1)

    await act(async () => FakeImage.instances[0].onload?.(new Event('load')))
    expect(container.querySelector('img')).toBe(image)
    expect(image.src).toContain('second')
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:thumbnail-first')

    await render(null)
    expect(container.querySelector('img')).toBeNull()
  })
})

async function render(candidate: Blob | null): Promise<void> {
  await act(async () => root?.render(<Harness candidate={candidate} />))
}

function Harness({ candidate }: { candidate: Blob | null }) {
  const source = useDecodedImageSource(candidate)
  return source ? <img alt="" src={source} /> : null
}

class FakeImage {
  static readonly instances: FakeImage[] = []

  onload: ((event: Event) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  src = ''

  constructor() {
    FakeImage.instances.push(this)
  }
}
