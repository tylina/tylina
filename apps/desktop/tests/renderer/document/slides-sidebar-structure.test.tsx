// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { useSlidesModeController } from
  '../../../../../packages/editor/src/document/slides-mode'
import { SlidesSidebar, type SlidesSidebarModel } from
  '../../../../../packages/editor/src/document/slides-sidebar'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Slides sidebar structural response', () => {
  test('adds a physical-page card before the new raster thumbnail exists', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const firstPage = createPage(0, 160, 90)
    await render([firstPage])
    const firstCard = container.querySelector('.slidesSidebarThumbnail')
    expect(container.querySelectorAll('.slidesSidebarThumbnail')).toHaveLength(1)
    expect(firstCard?.querySelector('img')).not.toBeNull()

    await render([firstPage, createPage(1, 120, 120)])

    const cards = container.querySelectorAll('.slidesSidebarThumbnail')
    expect(cards).toHaveLength(2)
    expect(cards[0]).toBe(firstCard)
    expect(cards[1].querySelector('img')).toBeNull()
    expect(
      cards[1].querySelector<HTMLElement>('.slidesSidebarPageFrame')?.style.aspectRatio
    ).toBe('120 / 120')
  })

  test('keeps the independent aspect ratio of every physical page', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await render([
      createPage(0, 320, 180),
      createPage(1, 180, 320),
      createPage(2, 240, 240)
    ])

    const frames = [...container.querySelectorAll<HTMLElement>(
      '.slidesSidebarPageFrame'
    )]
    expect(frames.map((frame) => frame.style.aspectRatio)).toEqual([
      '320 / 180',
      '180 / 320',
      '240 / 240'
    ])
  })
})

async function render(pages: ReturnType<typeof createPage>[]): Promise<void> {
  await act(async () => root?.render(<Harness pages={pages} />))
}

function Harness({ pages }: { pages: ReturnType<typeof createPage>[] }) {
  const navigation = useSlidesModeController({
    enabled: true,
    feedbackPageIndex: null,
    pages
  })
  const firstPage = pages[0]
  const model: SlidesSidebarModel = {
    navigation,
    inspection: null,
    stage: 'loading',
    issue: null,
    busy: false,
    constructors: { stage: 'idle', items: [], afterLogicalSlideIndex: undefined },
    thumbnails: {
      lastError: null,
      pages: new Map(firstPage ? [[0, {
        pageIndex: 0,
        pageSize: firstPage.pageSize,
        pixelWidth: 160,
        pixelHeight: 90,
        renderGeneration: 1,
        sourceRevision: 0,
        png: new Blob(['first-page'], { type: 'image/png' })
      }]] : []),
      rendererAttached: true,
      setDemand: vi.fn(),
      attachRenderer: vi.fn()
    }
  }
  return <SlidesSidebar model={model} />
}

function createPage(pageIndex: number, width: number, height: number) {
  return {
    pageIndex,
    pageSize: { width, height },
    pageOffset: { x: 0, y: pageIndex * (height + 5) },
    svg: ''
  }
}
