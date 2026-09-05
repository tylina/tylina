// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  createIncrementalSvgDomRenderer,
  restorePatchedTypstSvgPageOrder
} from '../../../../../packages/editor/src/preview/incremental-svg-dom-renderer'

const renderers: Array<{ dispose(): void }> = []

afterEach(() => {
  for (const renderer of renderers.splice(0)) renderer.dispose()
})

describe('incremental SVG DOM renderer performance boundaries', () => {
  test('reports opt-in phase timings without changing the render result', async () => {
    const fakeRenderer = createFakeRenderer()
    const phaseSamples: Array<{ phase: string; durationMs: number }> = []
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never,
      performanceObserver: (sample) => phaseSamples.push(sample)
    })
    renderers.push(renderer)

    const result = await renderer.applyFrame(createFrame('new', 1))

    expect(result.pageCount).toBe(1)
    expect(phaseSamples.map((sample) => sample.phase)).toEqual(expect.arrayContaining([
      'decode-frame',
      'merge-frame',
      'read-session-layout',
      'render-svg',
      'parse-svg',
      'patch-svg-dom',
      'decorate-pages',
      'read-rendered-layout',
      'verify-page-content',
      'total'
    ]))
    expect(phaseSamples.every((sample) => sample.durationMs >= 0)).toBe(true)
  })

  test('does not scan the full SVG subtree for top-level page metadata', async () => {
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: createFakeRenderer() as never
    })
    renderers.push(renderer)

    await renderer.applyFrame(createFrame('new', 1))
    const svg = rootElement.firstElementChild as SVGElement
    const originalQuerySelectorAll = svg.querySelectorAll.bind(svg)
    const rootSelectors: string[] = []
    svg.querySelectorAll = ((selector: string) => {
      rootSelectors.push(selector)
      return originalQuerySelectorAll(selector)
    }) as typeof svg.querySelectorAll

    await renderer.applyFrame(createFrame('diff-v1', 2))

    expect(rootSelectors).not.toContain('.typst-page')
    expect(rootSelectors.some((selector) => selector.includes('.typst-page-inner'))).toBe(false)
  })

  test('keeps already ordered page nodes attached during order verification', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const firstPage = createPage('page-one')
    const secondPage = createPage('page-two')
    svg.append(firstPage, secondPage)
    const appendSpy = vi.spyOn(svg, 'append')

    expect(restorePatchedTypstSvgPageOrder(svg, ['page-one', 'page-two'])).toBe(true)

    expect(appendSpy).not.toHaveBeenCalled()
    expect([...svg.children]).toEqual([firstPage, secondPage])
  })
})

function createFakeRenderer() {
  const session = {
    doc_width: 240,
    doc_height: 480,
    pages_info: {
      page_count: 1,
      page: () => ({ width_pt: 240, height_pt: 480 })
    },
    free() {}
  }
  return {
    create_session: () => session,
    manipulate_data: () => undefined,
    render_svg_diff: () => createPatchableSvg(),
    svg_data: () => createPatchableSvg()
  }
}

function createFrame(frameKind: 'new' | 'diff-v1', sourceRevision: number) {
  const payload = `${frameKind},frame-${sourceRevision}`
  return {
    sourceRevision,
    pageCount: 1,
    frameKind,
    frameBase64: btoa(payload),
    byteLength: payload.length
  } as const
}

function createPatchableSvg(): string {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="480">' +
    '<defs class="glyph"></defs><defs class="clip-path"></defs>' +
    '<style data-reuse="1"></style>' +
    '<g class="typst-page" data-tid="page" data-page-width="240" ' +
    'data-page-height="480"><rect width="1" height="1"/></g></svg>'
}

function createPage(identity: string): SVGElement {
  const page = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  page.classList.add('typst-page')
  page.setAttribute('data-tid', identity)
  return page
}
