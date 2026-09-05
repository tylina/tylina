// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('@myriaddreamin/typst-ts-renderer', () => ({
  default: vi.fn(),
  RenderPageImageOptions: class RenderPageImageOptions {
    background_color?: string
    page_off = 0
    pixel_per_pt?: number
  },
  RenderSession: class RenderSession {},
  TypstRenderer: class TypstRenderer {}
}))

import { createIncrementalSvgDomRenderer } from
  '../../../../../packages/editor/src/preview/incremental-svg-dom-renderer'

function createTwoPageSvg(): string {
  const pageSizes = [
    { width: 160, height: 90 },
    { width: 90, height: 160 }
  ]
  const pages = pageSizes.map(({ width, height }, pageIndex) =>
    `<g class="typst-page" data-tid="page-${pageIndex}" ` +
    `data-page-width="${width}" data-page-height="${height}">` +
    `<rect width="${width}" height="${height}"/></g>`
  ).join('')
  return '<svg xmlns="http://www.w3.org/2000/svg">' +
    '<defs class="glyph"></defs><defs class="clip-path"></defs>' +
    `<style data-reuse="1"></style>${pages}</svg>`
}

function createPagesInfo(): {
  page_count: number
  page(pageIndex: number): {
    free(): void
    height_pt: number
    page_off: number
    width_pt: number
  }
  free(): void
} {
  return {
    page_count: 2,
    page: (pageIndex) => ({
      free: vi.fn(),
      height_pt: pageIndex === 0 ? 90 : 160,
      page_off: pageIndex,
      width_pt: pageIndex === 0 ? 160 : 90
    }),
    free: vi.fn()
  }
}

describe('incremental SVG page thumbnail rendering', () => {
  afterEach(() => vi.restoreAllMocks())

  test('rasterizes only the requested page from the matching render revision', async () => {
    const renderPageToCanvas = vi.fn(async (
      _session: unknown,
      _context: CanvasRenderingContext2D,
      options: { background_color?: string; page_off: number; pixel_per_pt?: number }
    ) => options)
    const fakeSession = {
      doc_height: 185,
      doc_width: 160,
      free: vi.fn(),
      get pages_info() {
        return createPagesInfo()
      }
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      manipulate_data: vi.fn(),
      render_page_to_canvas: renderPageToCanvas,
      render_svg_diff: () => createTwoPageSvg()
    }
    const context = {} as CanvasRenderingContext2D
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      (callback) => callback(new Blob(['png'], { type: 'image/png' }))
    )
    const renderer = await createIncrementalSvgDomRenderer({
      renderer: fakeRenderer as never,
      rootElement: document.createElement('div')
    })

    await renderer.applyFrame({
      byteLength: 'new,frame'.length,
      frameBase64: btoa('new,frame'),
      frameKind: 'new',
      pageCount: 2,
      sourceRevision: 7
    })
    const stale = await renderer.renderThumbnailPage({
      pageIndex: 1,
      pixelPerPt: 0.5,
      sourceRevision: 6
    })
    const current = await renderer.renderThumbnailPage({
      pageIndex: 1,
      pixelPerPt: 0.5,
      sourceRevision: 7
    })

    expect(stale).toBeNull()
    expect(renderPageToCanvas).toHaveBeenCalledOnce()
    expect(renderPageToCanvas.mock.calls[0]?.[1]).toBe(context)
    expect(renderPageToCanvas.mock.calls[0]?.[2]).toMatchObject({
      background_color: '#ffffff',
      page_off: 1,
      pixel_per_pt: 0.5
    })
    expect(current).toMatchObject({
      pageIndex: 1,
      pageSize: { width: 90, height: 160 },
      pixelHeight: 80,
      pixelWidth: 45,
      sourceRevision: 7
    })
    expect(current?.png.type).toBe('image/png')

    renderer.dispose()
  })
})
