// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'

import {
  createIncrementalSvgDomRenderer
} from '../../../../../packages/editor/src/preview/incremental-svg-dom-renderer'
import { findRepoRootPath } from '../../repo-root'

const repoRootPath = findRepoRootPath()
const mainFilePath = '/workspace/main.typ'
const sidecarCommand = process.env.TYLINA_TINYMIST_SIDECAR
  ?? resolve(
    repoRootPath,
    `target/debug/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`
  )
const requireFromTest = createRequire(import.meta.url)
const rendererWasm = readFileSync(
  requireFromTest.resolve('@myriaddreamin/typst-ts-renderer/wasm')
)

describe('incremental SVG DOM renderer lifecycle', () => {
  const renderers: Array<{ dispose(): void }> = []
  const sidecars: Array<{ dispose(): void }> = []

  afterEach(() => {
    for (const renderer of renderers.splice(0)) renderer.dispose()
    for (const sidecar of sidecars.splice(0)) sidecar.dispose()
  })

  test('rebuilds a changed page layout without depending on a diff render', async () => {
    const session = {
      doc_width: 200,
      doc_height: 100,
      pageCount: 1,
      pages_info: {
        get page_count() {
          return session.pageCount
        },
        page: () => ({ width_pt: 200, height_pt: 100 })
      },
      free() {}
    }
    const rendererApi = {
      create_session: () => session,
      reset: () => undefined,
      manipulate_data: (_session: typeof session, _action: string, payload: Uint8Array) => {
        if (new TextDecoder().decode(payload) === 'two-pages') {
          session.pageCount = 2
          session.doc_height = 200
        }
      },
      render_svg_diff: vi.fn(() => {
        if (session.pageCount !== 1) {
          throw new Error('diff rendering is unavailable after pagination changed')
        }
        return createPageSvg(1)
      }),
      svg_data: vi.fn(() => createPageSvg(2))
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: rendererApi as never
    })
    renderers.push(renderer)

    await renderer.applyFrame(frame(1, 'new', 'one-page'))
    const result = await renderer.applyFrame(frame(2, 'diff-v1', 'two-pages'))

    expect(result.pageCount).toBe(2)
    expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(2)
    expect(rendererApi.render_svg_diff).toHaveBeenCalledOnce()
    expect(rendererApi.svg_data).toHaveBeenCalledOnce()
  })

  test('recovers a new frame when diff rendering fails before DOM patching', async () => {
    const session = createSinglePageSession()
    const rendererApi = {
      create_session: () => session,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: vi.fn(() => {
        throw new Error('diff renderer failed')
      }),
      svg_data: vi.fn(() => createPageSvg(1))
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: rendererApi as never
    })
    renderers.push(renderer)

    const result = await renderer.applyFrame(frame(1, 'new', 'one-page'))

    expect(result.pageCount).toBe(1)
    expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(1)
    expect(rendererApi.render_svg_diff).toHaveBeenCalledOnce()
    expect(rendererApi.svg_data).toHaveBeenCalledOnce()
  })

  test('preserves incoming definition updates without full-session recovery', async () => {
    const session = createSinglePageSession()
    let renderCount = 0
    const rendererApi = {
      create_session: () => session,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: vi.fn(() => {
        renderCount += 1
        return renderCount === 1
          ? createReferencedPageSvg(['present'], ['present'])
          : createReferencedPageSvg(['missing'], ['present', 'missing'])
      }),
      svg_data: vi.fn(() => {
        throw new Error('Definition updates must not require a full-session SVG')
      })
    }
    const rootElement = document.createElement('div')
    const phases: string[] = []
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: rendererApi as never,
      performanceObserver: (sample) => phases.push(sample.phase)
    })
    renderers.push(renderer)

    await renderer.applyFrame(frame(1, 'new', 'initial-definitions'))
    await renderer.applyFrame(frame(2, 'diff-v1', 'new-definition'))

    expect(rootElement.querySelector('#present')).not.toBeNull()
    expect(rootElement.querySelector('#missing')).not.toBeNull()
    expect(rendererApi.svg_data).not.toHaveBeenCalled()
    expect(phases).toContain('synchronize-local-definitions')
    expect(phases).not.toContain('recover-svg')
  })

  test('recovers an incomplete new-frame diff from the full render session', async () => {
    const session = {
      doc_width: 200,
      doc_height: 205,
      pages_info: {
        page_count: 2,
        page: () => ({ width_pt: 200, height_pt: 100 })
      },
      free() {}
    }
    const rendererApi = {
      create_session: () => session,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: vi.fn(() => createPageSvg(1)),
      svg_data: vi.fn(() => createPageSvg(2))
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: rendererApi as never
    })
    renderers.push(renderer)

    const result = await renderer.applyFrame(frame(1, 'new', 'two-pages'))

    expect(result.pageCount).toBe(2)
    expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(2)
    expect(rendererApi.render_svg_diff).toHaveBeenCalledOnce()
    expect(rendererApi.svg_data).toHaveBeenCalledOnce()
  })

  test('recovers a same-layout incremental frame when diff rendering fails', async () => {
    const session = createSinglePageSession()
    let renderCount = 0
    const rendererApi = {
      create_session: () => session,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: vi.fn(() => {
        renderCount += 1
        if (renderCount === 2) {
          throw new Error('diff renderer failed')
        }
        return createPageSvg(1)
      }),
      svg_data: vi.fn(() => createPageSvg(1))
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: rendererApi as never
    })
    renderers.push(renderer)

    await renderer.applyFrame(frame(1, 'new', 'one-page'))
    const result = await renderer.applyFrame(frame(2, 'diff-v1', 'same-layout'))

    expect(result.pageCount).toBe(1)
    expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(1)
    expect(rendererApi.render_svg_diff).toHaveBeenCalledTimes(2)
    expect(rendererApi.svg_data).toHaveBeenCalledOnce()
  })

  test('keeps one session while moving from pages through zero pages and back', async () => {
    const session = {
      doc_width: 200,
      doc_height: 100,
      pageCount: 1,
      pages_info: {
        get page_count() {
          return session.pageCount
        },
        page: () => ({ width_pt: 200, height_pt: 100 })
      },
      free: vi.fn()
    }
    const rendererApi = {
      create_session: vi.fn(() => session),
      reset: () => undefined,
      manipulate_data: (_session: typeof session, _action: string, payload: Uint8Array) => {
        const contents = new TextDecoder().decode(payload)
        session.pageCount = contents === 'zero-pages' ? 0 : contents === 'two-pages' ? 2 : 1
        session.doc_height = session.pageCount * 100
      },
      render_svg_diff: vi.fn(() => createPageSvg(session.pageCount)),
      svg_data: vi.fn(() => createPageSvg(session.pageCount))
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: rendererApi as never
    })
    renderers.push(renderer)

    await renderer.applyFrame(frame(1, 'new', 'one-page'))
    const emptyResult = await renderer.applyFrame(frame(2, 'diff-v1', 'zero-pages'))
    const restoredResult = await renderer.applyFrame(frame(3, 'diff-v1', 'two-pages'))

    expect(emptyResult.pageCount).toBe(0)
    expect(restoredResult.pageCount).toBe(2)
    expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(2)
    expect(rendererApi.create_session).toHaveBeenCalledOnce()
    expect(rendererApi.render_svg_diff).toHaveBeenCalledOnce()
    expect(rendererApi.svg_data).toHaveBeenCalledOnce()
    expect(session.free).not.toHaveBeenCalled()
  })

  test('recovers changed per-page sizes when the overall document size is unchanged', async () => {
    const session = {
      doc_width: 200,
      doc_height: 205,
      widths: [200, 100],
      pages_info: {
        page_count: 2,
        page: (index: number) => ({
          width_pt: session.widths[index],
          height_pt: 100
        })
      },
      free() {}
    }
    const rendererApi = {
      create_session: () => session,
      reset: () => undefined,
      manipulate_data: (_session: typeof session, _action: string, payload: Uint8Array) => {
        if (new TextDecoder().decode(payload) === 'swap-page-widths') {
          session.widths = [100, 200]
        }
      },
      render_svg_diff: vi.fn(() => createSizedPageSvg([200, 100])),
      svg_data: vi.fn(() => createSizedPageSvg(session.widths))
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: rendererApi as never
    })
    renderers.push(renderer)

    await renderer.applyFrame(frame(1, 'new', 'initial-page-widths'))
    const result = await renderer.applyFrame(frame(2, 'diff-v1', 'swap-page-widths'))

    expect(result.documentSize).toEqual({ width: 200, height: 205 })
    expect(result.pages.map((page) => page.pageSize.width)).toEqual([100, 200])
    expect(rendererApi.render_svg_diff).toHaveBeenCalledTimes(2)
    expect(rendererApi.svg_data).toHaveBeenCalledOnce()
  })

  test('rejects an incomplete full-session SVG instead of accepting missing pages', async () => {
    const session = {
      doc_width: 200,
      doc_height: 205,
      pageCount: 1,
      pages_info: {
        get page_count() {
          return session.pageCount
        },
        page: () => ({ width_pt: 200, height_pt: 100 })
      },
      free() {}
    }
    const rendererApi = {
      create_session: () => session,
      reset: () => undefined,
      manipulate_data: (_session: typeof session, _action: string, payload: Uint8Array) => {
        if (new TextDecoder().decode(payload) === 'two-pages') {
          session.pageCount = 2
        }
      },
      render_svg_diff: vi.fn(() => createPageSvg(1)),
      svg_data: vi.fn(() => createPageSvg(1))
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: rendererApi as never
    })
    renderers.push(renderer)

    await renderer.applyFrame(frame(1, 'new', 'one-page'))

    await expect(
      renderer.applyFrame(frame(2, 'diff-v1', 'two-pages'))
    ).rejects.toThrow('Full Typst SVG does not match the render session page layout')
  })

  test('matches SVG page dimensions using typst.ts integer page sizing', async () => {
    const session = {
      doc_width: 595.2755737304688,
      doc_height: 841.8897705078125,
      pages_info: {
        page_count: 1,
        page: () => ({
          width_pt: 595.2755737304688,
          height_pt: 841.8897705078125
        })
      },
      free() {}
    }
    const rendererApi = {
      create_session: () => session,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: vi.fn(() => createSizedPageSvg([596], 842)),
      svg_data: vi.fn(() => createSizedPageSvg([596], 842))
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: rendererApi as never
    })
    renderers.push(renderer)

    await renderer.applyFrame(frame(1, 'new', 'a4-page'))
    const result = await renderer.applyFrame(frame(2, 'diff-v1', 'a4-page-edit'))

    expect(result.pages[0]?.pageSize).toEqual({ width: 596, height: 842 })
    expect(rendererApi.render_svg_diff).toHaveBeenCalledTimes(2)
    expect(rendererApi.svg_data).not.toHaveBeenCalled()
  })

  test('renders real incremental frames from content through a blank document and back', async () => {
    const sources = [
      'First page.\n',
      '',
      'First page.\n#pagebreak()\nSecond page.\n'
    ]
    const initialWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: sources[0] }
    })
    const sidecar = createTinymistSidecarClient({
      command: sidecarCommand,
      args: ['--serve'],
      cwd: repoRootPath
    })
    sidecars.push(sidecar)
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      wasmModule: rendererWasm
    })
    renderers.push(renderer)
    const pageCounts: number[] = []

    for (const [index, contents] of sources.entries()) {
      const workspace = {
        ...initialWorkspace,
        sourceRevision: initialWorkspace.sourceRevision + index,
        files: {
          [mainFilePath]: { path: mainFilePath, contents }
        }
      }
      const frame = await sidecar.compileToIncrementalSvgFrame({
        workspace,
        full: index === 0
      })
      const result = await renderer.applyFrame(frame)
      pageCounts.push(result.pageCount)
    }

    expect(pageCounts).toEqual([1, 1, 2])
    expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(2)
  }, 30_000)
})

function frame(
  sourceRevision: number,
  frameKind: 'new' | 'diff-v1',
  payload: string
) {
  const contents = `${frameKind},${payload}`
  return {
    sourceRevision,
    pageCount: 1,
    frameKind,
    frameBase64: btoa(contents),
    byteLength: contents.length
  }
}

function createPageSvg(pageCount: number): string {
  const pages = Array.from(
    { length: pageCount },
    (_, index) =>
      `<g class="typst-page" data-tid="page-${index}" ` +
      `data-page-width="200" data-page-height="100"><text>${index}</text></g>`
  ).join('')
  return '<svg xmlns="http://www.w3.org/2000/svg">' +
    '<defs class="glyph"></defs><defs class="clip-path"></defs>' +
    `<style data-reuse="1"></style>${pages}</svg>`
}

function createSinglePageSession() {
  return {
    doc_width: 200,
    doc_height: 100,
    pages_info: {
      page_count: 1,
      page: () => ({ width_pt: 200, height_pt: 100 })
    },
    free() {}
  }
}

function createReferencedPageSvg(
  definitionIds: string[],
  referenceIds: string[]
): string {
  const definitions = definitionIds
    .map((id) => `<path id="${id}" d="M 0 0 L 1 1"/>`)
    .join('')
  const references = referenceIds
    .map((id) => `<use href="#${id}"/>`)
    .join('')
  return '<svg xmlns="http://www.w3.org/2000/svg">' +
    `<defs class="glyph">${definitions}</defs>` +
    '<defs class="clip-path"></defs><style data-reuse="1"></style>' +
    '<g class="typst-page" data-tid="page-0" ' +
    `data-page-width="200" data-page-height="100">${references}</g></svg>`
}

function createSizedPageSvg(widths: number[], height = 100): string {
  const pages = widths.map(
    (width, index) =>
      `<g class="typst-page" data-tid="page-${index}" ` +
      `data-page-width="${width}" data-page-height="${height}">` +
      `<rect width="${width}" height="${height}"/></g>`
  ).join('')
  return '<svg xmlns="http://www.w3.org/2000/svg">' +
    '<defs class="glyph"></defs><defs class="clip-path"></defs>' +
    `<style data-reuse="1"></style>${pages}</svg>`
}
