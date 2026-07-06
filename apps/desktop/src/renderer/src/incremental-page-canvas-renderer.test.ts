// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest'

import { createIncrementalPageCanvasRenderer } from './incremental-page-canvas-renderer'

function createFramePayload(kind: 'new' | 'diff-v1', payload: string) {
  const text = `${kind},${payload}`
  return {
    sourceRevision: 1,
    frameKind: kind,
    frameBase64: btoa(text),
    byteLength: text.length
  }
}

describe('incremental page canvas renderer', () => {
  test('renders one canvas page record per Typst page instead of one flat SVG', async () => {
    const renderPageOffsets: number[] = []
    const renderTargets: unknown[] = []
    const fakeSession = {
      doc_width: 220,
      doc_height: 300,
      pages_info: {
        page_count: 2,
        page: (index: number) => ({
          width_pt: 220,
          height_pt: index === 0 ? 120 : 180,
          page_off: index
        })
      },
      free() {}
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      manipulate_data: () => undefined,
      render_page_to_canvas: async (_session: typeof fakeSession, canvasTarget: unknown, options: { page_off: number }) => {
        renderPageOffsets.push(options.page_off)
        renderTargets.push(canvasTarget)
        return {}
      }
    }
    const rootElement = document.createElement('div')
    Object.defineProperty(rootElement, 'clientWidth', { value: 440 })
    const renderer = await createIncrementalPageCanvasRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })

    const result = await renderer.applyFrame(createFramePayload('new', 'first'))

    expect(result.pageCount).toBe(2)
    expect(result.pages.map((page) => page.pageIndex)).toEqual([0, 1])
    expect(renderPageOffsets).toEqual([0, 1])
    expect(renderTargets.every((target) => !(target instanceof HTMLCanvasElement))).toBe(true)
    expect(rootElement.querySelector('svg')).toBeNull()
    expect(rootElement.querySelectorAll('.typstIncrementalCanvasPage')).toHaveLength(2)
    expect(rootElement.querySelectorAll('canvas.typstIncrementalPageCanvas')).toHaveLength(2)
    expect(rootElement.querySelector('canvas')?.width).toBe(440)
    expect(rootElement.querySelector('canvas')?.height).toBe(240)
  })

  test('keeps the previous page host visible while preparing a replacement new frame', async () => {
    const visiblePageCountsDuringRender: number[] = []
    const fakeSession = {
      doc_width: 220,
      doc_height: 120,
      pages_info: {
        page_count: 1,
        page: () => ({ width_pt: 220, height_pt: 120, page_off: 0 })
      },
      free() {}
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      manipulate_data: () => undefined,
      render_page_to_canvas: async () => {
        visiblePageCountsDuringRender.push(
          rootElement.querySelectorAll('.typstIncrementalCanvasPage').length
        )
        return {}
      }
    }
    const rootElement = document.createElement('div')
    Object.defineProperty(rootElement, 'clientWidth', { value: 220 })
    const renderer = await createIncrementalPageCanvasRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })

    await renderer.applyFrame(createFramePayload('new', 'first'))
    await renderer.applyFrame(createFramePayload('new', 'second'))

    expect(visiblePageCountsDuringRender).toEqual([0, 1])
    expect(rootElement.querySelectorAll('.typstIncrementalCanvasPage')).toHaveLength(1)
  })

  test('reuses unchanged page canvas records across frames', async () => {
    const fakeSession = {
      doc_width: 220,
      doc_height: 120,
      pages_info: {
        page_count: 1,
        page: () => ({ width_pt: 220, height_pt: 120, page_off: 0 })
      },
      free() {}
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      manipulate_data: () => undefined,
      render_page_to_canvas: async () => ({})
    }
    const rootElement = document.createElement('div')
    Object.defineProperty(rootElement, 'clientWidth', { value: 220 })
    const renderer = await createIncrementalPageCanvasRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })

    await renderer.applyFrame(createFramePayload('new', 'first'))
    const firstPage = rootElement.querySelector('.typstIncrementalCanvasPage')
    const firstCanvas = rootElement.querySelector('canvas.typstIncrementalPageCanvas')

    await renderer.applyFrame(createFramePayload('diff-v1', 'second'))

    expect(rootElement.querySelector('.typstIncrementalCanvasPage')).toBe(firstPage)
    expect(rootElement.querySelector('canvas.typstIncrementalPageCanvas')).toBe(firstCanvas)
  })

  test('removes stale page canvas records when the document shrinks', async () => {
    let pageCount = 2
    const fakeSession = {
      doc_width: 220,
      doc_height: 240,
      pages_info: {
        get page_count() {
          return pageCount
        },
        page: (index: number) => ({
          width_pt: 220,
          height_pt: 120,
          page_off: index
        })
      },
      free() {}
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      manipulate_data: () => undefined,
      render_page_to_canvas: async () => ({})
    }
    const rootElement = document.createElement('div')
    Object.defineProperty(rootElement, 'clientWidth', { value: 220 })
    const renderer = await createIncrementalPageCanvasRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })

    await renderer.applyFrame(createFramePayload('new', 'two-pages'))
    const firstPage = rootElement.querySelector('[data-page-index="0"]')
    const stalePage = rootElement.querySelector('[data-page-index="1"]')
    pageCount = 1
    await renderer.applyFrame(createFramePayload('diff-v1', 'one-page'))

    expect(rootElement.querySelectorAll('.typstIncrementalCanvasPage')).toHaveLength(1)
    expect(rootElement.querySelector('[data-page-index="0"]')).toBe(firstPage)
    expect(rootElement.querySelector('[data-page-index="1"]')).toBeNull()
    expect(stalePage?.isConnected).toBe(false)
  })
})
