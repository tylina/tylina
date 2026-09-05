// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  EditorToolPreviewPages,
  type EditorToolPreviewPage
} from '../../../../../packages/editor/src/editor-tools/preview-pages'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let pendingDecodes: Array<{
  reject(error: Error): void
  resolve(): void
}> = []

beforeEach(() => {
  pendingDecodes = []
  vi.stubGlobal('Image', class {
    decoding = 'auto'
    src = ''

    decode(): Promise<void> {
      return new Promise((resolve, reject) => {
        pendingDecodes.push({ resolve, reject })
      })
    }
  })
})

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  container = null
  root = null
  vi.unstubAllGlobals()
})

describe('editor tool preview pages', () => {
  test('keeps the last successful pages visible until every next SVG has loaded', async () => {
    mount([page(0, 'old')])

    expect(visibleImages()).toHaveLength(1)
    expect(visibleImages()[0].getAttribute('src')).toContain('old')

    render([page(0, 'next-a'), page(1, 'next-b')])
    expect(pendingDecodes).toHaveLength(2)
    expect(visibleImages()).toHaveLength(1)
    expect(visibleImages()[0].getAttribute('src')).toContain('old')

    await act(async () => {
      pendingDecodes[0].resolve()
      await Promise.resolve()
    })
    expect(visibleImages()).toHaveLength(1)
    expect(visibleImages()[0].getAttribute('src')).toContain('old')

    await act(async () => {
      pendingDecodes[1].resolve()
      await Promise.resolve()
    })
    expect(visibleImages()).toHaveLength(2)
    expect(visibleImages().map((image) => image.getAttribute('src'))).toEqual([
      expect.stringContaining('next-a'),
      expect.stringContaining('next-b')
    ])
    expect(container!.querySelector('.reviewPreview')?.getAttribute(
      'data-preview-pending'
    )).toBeNull()
  })

  test('keeps the visible page when the next SVG cannot be decoded', async () => {
    mount([page(0, 'old')])
    render([page(0, 'broken')])

    expect(pendingDecodes).toHaveLength(1)
    await act(async () => {
      pendingDecodes[0].reject(new Error('broken SVG'))
      await Promise.resolve()
    })

    expect(visibleImages()).toHaveLength(1)
    expect(visibleImages()[0].getAttribute('src')).toContain('old')
    expect(container!.querySelector('.reviewPreview')?.getAttribute(
      'data-preview-pending'
    )).toBeNull()
  })
})

function mount(pages: readonly EditorToolPreviewPage[]): void {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  render(pages)
}

function render(pages: readonly EditorToolPreviewPage[]): void {
  act(() => root?.render(
    <EditorToolPreviewPages
      className="reviewPreview"
      label="Preview"
      pages={pages}
    />
  ))
}

function visibleImages(): HTMLImageElement[] {
  return Array.from(
    container!.querySelectorAll<HTMLImageElement>('.reviewPreview > img')
  )
}

function page(pageIndex: number, value: string): EditorToolPreviewPage {
  return {
    pageIndex,
    svg: `<svg xmlns="http://www.w3.org/2000/svg"><text>${value}</text></svg>`
  }
}
