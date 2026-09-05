// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'
import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  createIncrementalSvgDomRenderer,
  createIncrementalSvgRenderWindowForViewport,
  restorePatchedTypstSvgPageOrder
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

function createPatchableSvg(dataWindow = ''): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="480" data-window="${dataWindow}"><defs class="glyph"></defs><defs class="clip-path"></defs><style data-reuse="1"></style><g class="typst-page" data-tid="page" data-page-width="240" data-page-height="480"><rect width="1" height="1"/></g></svg>`
}

function createTwoPageTypstSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" data-width="240" data-height="240">
    <g class="typst-page" data-page-width="200" data-page-height="100"><text>one</text></g>
    <g class="typst-page" data-page-width="180" data-page-height="120"><text>two</text></g>
  </svg>`
}

function createReusableTwoPageTypstSvg({ secondPageText = 'two' } = {}): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" data-width="240" data-height="240">
    <defs class="glyph"></defs>
    <defs class="clip-path"></defs>
    <style data-reuse="1"></style>
    <g class="typst-page" data-tid="page-one" data-reuse-from="page-one" data-page-width="200" data-page-height="100"><text>one</text></g>
    <g class="typst-page" data-tid="page-two" data-reuse-from="page-two" data-page-width="200" data-page-height="100"><text>${secondPageText}</text></g>
  </svg>`
}

function createUniformPageTypstSvg(pageCount: number, width: number, height: number): string {
  const pages = Array.from(
    { length: pageCount },
    (_, index) =>
      `<g class="typst-page" data-tid="page-${index}" ` +
      `data-page-width="${width}" data-page-height="${height}">` +
      `<rect width="${width}" height="${height}"/></g>`
  ).join('')
  return '<svg xmlns="http://www.w3.org/2000/svg">' +
    '<defs class="glyph"></defs><defs class="clip-path"></defs>' +
    `<style data-reuse="1"></style>${pages}</svg>`
}

describe('incremental SVG DOM renderer', () => {
  const renderers: Array<{ dispose(): void }> = []
  const sidecars: Array<{ dispose(): void }> = []

  afterEach(() => {
    for (const renderer of renderers.splice(0)) {
      renderer.dispose()
    }
    for (const sidecar of sidecars.splice(0)) {
      sidecar.dispose()
    }
    vi.restoreAllMocks()
  })

  test('merges real Tinymist frames and patches existing SVG DOM with typst.ts patchRoot', async () => {
    const source =
      '#set page(width: 220pt, height: 120pt, margin: 10pt)\nFirst page unchanged.\n#pagebreak()\nSecond page before.\n'
    const editedSource = source.replace('Second page before.', 'Second page after.')
    const firstWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const secondWorkspace = {
      ...firstWorkspace,
      sourceRevision: firstWorkspace.sourceRevision + 1,
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: editedSource
        }
      }
    }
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

    const firstFrame = await sidecar.compileToIncrementalSvgFrame({
      workspace: firstWorkspace,
      full: true
    })
    const firstRender = await renderer.applyFrame(firstFrame)

    expect(firstFrame.frameKind).toBe('new')
    expect(firstRender.pageCount).toBe(2)
    expect(firstRender.pages.map((page) => page.pageOffset)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 125 }
    ])
    expect(rootElement.querySelector('svg')).not.toBeNull()
    expect(rootElement.innerHTML.length).toBeGreaterThan(1000)

    const svgElementBeforePatch = rootElement.querySelector('svg')
    const htmlBeforePatch = rootElement.innerHTML
    const secondFrame = await sidecar.compileToIncrementalSvgFrame({
      workspace: secondWorkspace,
      full: false
    })
    const secondRender = await renderer.applyFrame(secondFrame)

    expect(secondFrame.frameKind).toBe('diff-v1')
    expect(secondRender.pageCount).toBe(2)
    expect(rootElement.querySelector('svg')).toBe(svgElementBeforePatch)
    expect(rootElement.innerHTML).not.toBe(htmlBeforePatch)
    expect(rootElement.innerHTML.length).toBeGreaterThan(1000)
  }, 60_000)

  test('keeps every real SVG page populated while incremental edits add and remove a page', async () => {
    const source =
      '#set page(width: 220pt, height: 120pt, margin: 10pt)\nFirst page.\n#pagebreak()\nSecond page.\n'
    const sourceWithThirdPage = `${source}#pagebreak()\nThird page.\n`
    const finalSource = source.replace('First page.', 'First page after rapid editing.')
    const firstWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const secondWorkspace = {
      ...firstWorkspace,
      sourceRevision: firstWorkspace.sourceRevision + 1,
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: sourceWithThirdPage
        }
      }
    }
    const thirdWorkspace = {
      ...secondWorkspace,
      sourceRevision: secondWorkspace.sourceRevision + 1,
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: finalSource
        }
      }
    }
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

    const firstFrame = await sidecar.compileToIncrementalSvgFrame({
      workspace: firstWorkspace,
      full: true
    })
    const secondFrame = await sidecar.compileToIncrementalSvgFrame({
      workspace: secondWorkspace,
      full: false
    })
    const thirdFrame = await sidecar.compileToIncrementalSvgFrame({
      workspace: thirdWorkspace,
      full: false
    })

    await renderer.applyFrame(firstFrame)
    const initialSvg = rootElement.querySelector('svg')
    const expanded = await renderer.applyFrame(secondFrame)
    const expandedSvg = rootElement.querySelector('svg')
    const contracted = await renderer.applyFrame(thirdFrame)

    expect(firstFrame.frameKind).toBe('new')
    expect(secondFrame.frameKind).toBe('diff-v1')
    expect(thirdFrame.frameKind).toBe('diff-v1')
    expect(expanded.pageCount).toBe(3)
    expect(contracted.pageCount).toBe(2)
    expect(expandedSvg).not.toBe(initialSvg)
    expect(rootElement.querySelector('svg')).not.toBe(expandedSvg)
    const finalPages = [...rootElement.querySelectorAll('.typst-page')]
    expect(finalPages).toHaveLength(2)
    expect(finalPages.every((page) => page.childElementCount > 0)).toBe(true)
  }, 60_000)

  test('restores a reused page when its live SVG content was lost', async () => {
    const fakeSession = {
      doc_width: 240,
      doc_height: 240,
      pages_info: {
        page_count: 2,
        page: () => ({ width_pt: 200, height_pt: 100 })
      },
      free() {}
    }
    const fullSvg = createReusableTwoPageTypstSvg()
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: () => fullSvg,
      svg_data: vi.fn(() => fullSvg)
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })
    renderers.push(renderer)

    await renderer.applyFrame({
      sourceRevision: 1,
      pageCount: 2,
      frameKind: 'new',
      frameBase64: btoa('new,first'),
      byteLength: 'new,first'.length
    })
    rootElement.querySelectorAll('.typst-page')[1]?.replaceChildren()

    await renderer.applyFrame({
      sourceRevision: 2,
      pageCount: 2,
      frameKind: 'diff-v1',
      frameBase64: btoa('diff-v1,second'),
      byteLength: 'diff-v1,second'.length
    })

    expect([...rootElement.querySelectorAll('.typst-page')].map((page) => page.textContent)).toEqual([
      'one',
      'two'
    ])
    expect(fakeRenderer.svg_data).toHaveBeenCalledOnce()
  })

  test('restores all pages when an incremental patch drops its page groups', async () => {
    const fakeSession = {
      doc_width: 240,
      doc_height: 240,
      pages_info: {
        page_count: 2,
        page: () => ({ width_pt: 200, height_pt: 100 })
      },
      free() {}
    }
    const fullSvg = createReusableTwoPageTypstSvg()
    let renderCount = 0
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: () => {
        renderCount += 1
        return renderCount === 1 ? fullSvg : createPatchableSvg()
      },
      svg_data: vi.fn(() => fullSvg)
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })
    renderers.push(renderer)

    await renderer.applyFrame({
      sourceRevision: 1,
      pageCount: 2,
      frameKind: 'new',
      frameBase64: btoa('new,first'),
      byteLength: 'new,first'.length
    })
    const result = await renderer.applyFrame({
      sourceRevision: 2,
      pageCount: 2,
      frameKind: 'diff-v1',
      frameBase64: btoa('diff-v1,second'),
      byteLength: 'diff-v1,second'.length
    })

    expect(result.pageCount).toBe(2)
    expect([...rootElement.querySelectorAll('.typst-page')].map((page) => page.textContent)).toEqual([
      'one',
      'two'
    ])
    expect(fakeRenderer.svg_data).toHaveBeenCalledOnce()
  })

  test('accepts a successful zero-page frame without parsing an empty SVG patch', async () => {
    const fakeSession = {
      doc_width: 0,
      doc_height: 0,
      pages_info: {
        page_count: 0,
        page: () => {
          throw new Error('zero-page sessions have no page metadata')
        }
      },
      free() {}
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: vi.fn(() => ''),
      svg_data: vi.fn(() => '')
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })
    renderers.push(renderer)

    const result = await renderer.applyFrame({
      sourceRevision: 1,
      pageCount: 0,
      frameKind: 'new',
      frameBase64: btoa('new,empty'),
      byteLength: 'new,empty'.length
    })

    expect(result.pageCount).toBe(0)
    expect(result.pages).toEqual([])
    expect(rootElement.querySelector('svg')).not.toBeNull()
    expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(0)
    expect(fakeRenderer.render_svg_diff).not.toHaveBeenCalled()
    expect(fakeRenderer.svg_data).not.toHaveBeenCalled()
  })

  test('keeps anonymous Touying slides populated through text and heading edits', async () => {
    const prelude =
      '#import "@preview/touying:0.7.3": *\n#import themes.simple: *\n#show: simple-theme.with(\n  aspect-ratio: "16-9",\n  config-page(width: 320pt, height: 180pt),\n)\n#set text(size: 12pt)\n= Sample Deck\n'
    const slides = Array.from(
      { length: 12 },
      (_, index) => `== Slide ${index + 1}\nSlide ${index + 1} body.\n`
    ).join('\n')
    const source = `${prelude}${slides}`
    const revisions = [
      source,
      source.replace('Slide 6 body.', 'Slide 6 body after editing.'),
      source.replace('Slide 6 body.', ''),
      source.replace('Slide 6 body.', 'Slide 6 body restored.'),
      `${source}\n== Added Slide\nAdded slide body.\n`,
      source.replace(
        '== Slide 7',
        '== Inserted Slide\nInserted body.\n\n== Slide 7'
      ),
      source.replace('== Slide 3\n', ''),
      source.replace('== Slide 10', '== Renamed Slide 10'),
      source.replace('Slide 8 body.', '#rect(fill: blue, width: 80pt, height: 24pt)'),
      source
    ]
    const initialWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: revisions[0] }
    })
    const sidecar = createTinymistSidecarClient({
      command: sidecarCommand,
      args: ['--serve'],
      cwd: repoRootPath
    })
    const referenceSidecar = createTinymistSidecarClient({
      command: sidecarCommand,
      args: ['--serve'],
      cwd: repoRootPath
    })
    sidecars.push(sidecar, referenceSidecar)
    const rootElement = document.createElement('div')
    const referenceRootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      wasmModule: rendererWasm
    })
    const referenceRenderer = await createIncrementalSvgDomRenderer({
      rootElement: referenceRootElement,
      wasmModule: rendererWasm
    })
    renderers.push(renderer, referenceRenderer)

    for (const [index, contents] of revisions.entries()) {
      const workspace = {
        ...initialWorkspace,
        sourceRevision: initialWorkspace.sourceRevision + index,
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents
          }
        }
      }
      const frame = await sidecar.compileToIncrementalSvgFrame({
        workspace,
        full: index === 0
      })
      const referenceFrame = await referenceSidecar.compileToIncrementalSvgFrame({
        workspace,
        full: true
      })
      const result = await renderer.applyFrame(frame)
      const referenceResult = await referenceRenderer.applyFrame(referenceFrame)
      const pages = [...rootElement.querySelectorAll('.typst-page')]

      expect(result.pageCount).toBeGreaterThan(10)
      expect(result.pageCount).toBe(referenceResult.pageCount)
      expect(pages).toHaveLength(result.pageCount)
      expect(pages.every((page) => page.childElementCount > 0)).toBe(true)
      expect(readRenderedPageMarkup(rootElement)).toEqual(
        readRenderedPageMarkup(referenceRootElement)
      )
    }
  }, 60_000)

  test('restores patched page DOM order from the renderer target identities', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const firstPage = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    const secondPage = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    firstPage.classList.add('typst-page')
    firstPage.setAttribute('data-tid', 'page-one')
    firstPage.textContent = 'first'
    secondPage.classList.add('typst-page')
    secondPage.setAttribute('data-tid', 'page-two')
    secondPage.textContent = 'second'
    svg.append(secondPage, firstPage)

    expect(restorePatchedTypstSvgPageOrder(svg, ['page-one', 'page-two'])).toBe(true)
    expect([...svg.querySelectorAll('.typst-page')].map((page) => page.textContent)).toEqual([
      'first',
      'second'
    ])
  })

  test('passes the requested viewport window to typst.ts SVG diff rendering', async () => {
    const renderSvgDiffCalls: Array<[number, number, number, number]> = []
    const fakeSession = {
      doc_width: 240,
      doc_height: 180,
      pages_info: {
        page_count: 1,
        page: () => ({ width_pt: 240, height_pt: 180 })
      },
      free() {}
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: (
        _session: typeof fakeSession,
        loX: number,
        loY: number,
        hiX: number,
        hiY: number
      ) => {
        renderSvgDiffCalls.push([loX, loY, hiX, hiY])
        return createUniformPageTypstSvg(1, 240, 180)
      }
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never,
      renderWindow: {
        loX: 0,
        loY: 120,
        hiX: 240,
        hiY: 360
      }
    })
    renderers.push(renderer)

    await renderer.applyFrame({
      sourceRevision: 1,
      pageCount: 1,
      frameKind: 'new',
      frameBase64: btoa('new,frame'),
      byteLength: 'new,frame'.length
    })

    expect(renderSvgDiffCalls).toEqual([[0, 120, 240, 360]])
  })

  test('decorates real SVG pages with Tinymist-style page placement and a 5pt page gap', async () => {
    const fakeSession = {
      doc_width: 240,
      doc_height: 220,
      pages_info: {
        page_count: 2,
          page: (pageIndex: number) =>
            pageIndex === 0
              ? { width_pt: 200, height_pt: 99.5 }
              : { width_pt: 180, height_pt: 119.5 }
      },
      free() {}
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: () => createTwoPageTypstSvg()
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })
    renderers.push(renderer)

    const result = await renderer.applyFrame({
      sourceRevision: 1,
      pageCount: 2,
      frameKind: 'new',
      frameBase64: btoa('new,frame'),
      byteLength: 'new,frame'.length
    })

    const svg = rootElement.querySelector('svg')
    const pages = [...rootElement.querySelectorAll('.typst-page')]
    const pageBackgrounds = [...rootElement.querySelectorAll('.typst-page-inner')]

    expect(result.documentSize).toEqual({ width: 200, height: 225 })
    expect(result.pages.map((page) => page.pageOffset)).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 105 }
    ])
    expect(svg?.getAttribute('viewBox')).toBe('0 0 200 225')
    expect(svg?.getAttribute('data-width')).toBe('200')
    expect(svg?.getAttribute('data-height')).toBe('225')
    expect(svg?.getAttribute('height')).toBe('225')
    expect(pages.map((page) => page.getAttribute('transform'))).toEqual([
      'translate(0, 0)',
      'translate(10, 105)'
    ])
    expect(pages.map((page) => page.getAttribute('data-y'))).toEqual(['0', '105'])
    expect(pageBackgrounds.map((rect) => rect.getAttribute('fill'))).toEqual([
      'white',
      'white'
    ])
    expect(pageBackgrounds.map((rect) => rect.getAttribute('height'))).toEqual([
      '10000',
      '12000'
    ])
  })

  test('keeps one typst.ts render session and applies full new frames through reset-current data', async () => {
    const sessions: Array<{
      id: number
      doc_width: number
      doc_height: number
      pages_info: { page_count: number; page: () => { width_pt: number; height_pt: number } }
      free: () => void
    }> = []
    const freedSessionIds: number[] = []
    const resetSessionIds: number[] = []
    const manipulateDataActions: string[] = []
    const fakeRenderer = {
      create_session: () => {
        const session = {
          id: sessions.length + 1,
          doc_width: 240,
          doc_height: 180,
          pages_info: {
            page_count: 1,
            page: () => ({ width_pt: 240, height_pt: 180 })
          },
          free: () => {
            freedSessionIds.push(session.id)
          }
        }
        sessions.push(session)
        return session
      },
      reset: (session: (typeof sessions)[number]) => {
        resetSessionIds.push(session.id)
      },
      manipulate_data: (_session: (typeof sessions)[number], action: string) => {
        manipulateDataActions.push(action)
      },
      render_svg_diff: () => createUniformPageTypstSvg(1, 240, 180)
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })
    renderers.push(renderer)

    await renderer.applyFrame({
      sourceRevision: 1,
      pageCount: 1,
      frameKind: 'new',
      frameBase64: btoa('new,first'),
      byteLength: 'new,first'.length
    })
    await renderer.applyFrame({
      sourceRevision: 2,
      pageCount: 1,
      frameKind: 'new',
      frameBase64: btoa('new,second'),
      byteLength: 'new,second'.length
    })

    expect(sessions.map((session) => session.id)).toEqual([1])
    expect(manipulateDataActions).toEqual(['reset', 'reset'])
    expect(freedSessionIds).toEqual([])
    expect(resetSessionIds).toEqual([])

    renderer.dispose()

    expect(freedSessionIds).toEqual([1])
  })

  test('rerenders a new viewport window from the existing typst.ts render session', async () => {
    const manipulateDataCalls: string[] = []
    const renderSvgDiffCalls: Array<[number, number, number, number]> = []
    const fakeSession = {
      doc_width: 240,
      doc_height: 480,
      pages_info: {
        page_count: 1,
        page: () => ({ width_pt: 240, height_pt: 480 })
      },
      free() {}
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: (_session: typeof fakeSession, action: string) => {
        manipulateDataCalls.push(action)
      },
      render_svg_diff: (
        _session: typeof fakeSession,
        loX: number,
        loY: number,
        hiX: number,
        hiY: number
      ) => {
        renderSvgDiffCalls.push([loX, loY, hiX, hiY])
        return createPatchableSvg(`${loX},${loY},${hiX},${hiY}`)
      }
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })
    renderers.push(renderer)

    await renderer.applyFrame(
      {
        sourceRevision: 1,
        pageCount: 1,
        frameKind: 'new',
        frameBase64: btoa('new,frame'),
        byteLength: 'new,frame'.length
      },
      {
        loX: 0,
        loY: 0,
        hiX: 240,
        hiY: 180
      }
    )
    const svgElementBeforeViewportRender = rootElement.querySelector('svg')

    await renderer.renderWindow({
      loX: 0,
      loY: 160,
      hiX: 240,
      hiY: 360
    })

    expect(manipulateDataCalls).toEqual(['reset'])
    expect(renderSvgDiffCalls).toEqual([
      [0, 0, 240, 180],
      [0, 160, 240, 360]
    ])
    expect(rootElement.querySelector('svg')).toBe(svgElementBeforeViewportRender)
  })

  test('detaches the render session on dispose even when wasm refuses immediate free', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const fakeSession = {
      doc_width: 240,
      doc_height: 180,
      pages_info: {
        page_count: 1,
        page: () => ({ width_pt: 240, height_pt: 180 })
      },
      free() {
        throw new Error('borrowed')
      }
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: () => createUniformPageTypstSvg(1, 240, 180)
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })

    await renderer.applyFrame({
      sourceRevision: 1,
      pageCount: 1,
      frameKind: 'new',
      frameBase64: btoa('new,frame'),
      byteLength: 'new,frame'.length
    })

    expect(() => renderer.dispose()).not.toThrow()
    expect(rootElement.querySelector('svg')).toBeNull()
    await expect(renderer.renderWindow()).rejects.toThrow(
      'Cannot render an incremental SVG viewport after disposal'
    )
    warnSpy.mockRestore()
  })

  test('releases a render session without clearing the last SVG', async () => {
    let freeCalls = 0
    const fakeSession = {
      doc_width: 240,
      doc_height: 180,
      pages_info: {
        page_count: 1,
        page: () => ({ width_pt: 240, height_pt: 180 })
      },
      free() {
        freeCalls += 1
      }
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: () => createUniformPageTypstSvg(1, 240, 180)
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })

    await renderer.applyFrame({
      sourceRevision: 1,
      pageCount: 1,
      frameKind: 'new',
      frameBase64: btoa('new,frame'),
      byteLength: 'new,frame'.length
    })

    const svgElementBeforeDispose = rootElement.querySelector('svg')

    renderer.dispose({ clearRoot: false })

    expect(freeCalls).toBe(1)
    expect(rootElement.querySelector('svg')).toBe(svgElementBeforeDispose)
    await expect(renderer.renderWindow()).rejects.toThrow(
      'Cannot render an incremental SVG viewport after disposal'
    )
  })

  test('keeps the previous SVG visible while rendering a replacement new frame', async () => {
    let currentFrameLabel = ''
    const visibleSvgDuringRender: Array<string | null> = []
    const fakeSession = {
      doc_width: 240,
      doc_height: 180,
      pages_info: {
        page_count: 1,
        page: () => ({ width_pt: 240, height_pt: 180 })
      },
      free() {}
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: (_session: typeof fakeSession, _mode: string, payload: Uint8Array) => {
        currentFrameLabel = new TextDecoder().decode(payload)
      },
      render_svg_diff: () => {
        visibleSvgDuringRender.push(
          rootElement.querySelector('svg')?.getAttribute('data-frame') ?? null
        )
        return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180" data-frame="${currentFrameLabel}"><g class="typst-page" data-page-width="240" data-page-height="180"><rect width="1" height="1"/></g></svg>`
      }
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })
    renderers.push(renderer)

    await renderer.applyFrame({
      sourceRevision: 1,
      pageCount: 1,
      frameKind: 'new',
      frameBase64: btoa('new,first'),
      byteLength: 'new,first'.length
    })
    await renderer.applyFrame({
      sourceRevision: 2,
      pageCount: 1,
      frameKind: 'new',
      frameBase64: btoa('new,second'),
      byteLength: 'new,second'.length
    })

    expect(visibleSvgDuringRender).toEqual([null, 'first'])
    expect(rootElement.querySelector('svg')?.getAttribute('data-frame')).toBe('second')
  })

  test('rebuilds directly from the session when an incremental frame changes layout', async () => {
    const renderSvgDiffCalls: Array<[number, number, number, number]> = []
    const textDecoder = new TextDecoder()
    const fakeSession = {
      doc_width: 240,
      doc_height: 480,
      pageCount: 1,
      pages_info: {
        get page_count() {
          return fakeSession.pageCount
        },
        page: () => ({ width_pt: 240, height_pt: fakeSession.doc_height })
      },
      free() {}
    }
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: (_session: typeof fakeSession, _mode: string, payload: Uint8Array) => {
        const payloadText = textDecoder.decode(payload)
        if (payloadText === 'two-pages') {
          fakeSession.doc_height = 960
          fakeSession.pageCount = 2
        } else {
          fakeSession.doc_height = 480
          fakeSession.pageCount = 1
        }
      },
      render_svg_diff: (
        _session: typeof fakeSession,
        loX: number,
        loY: number,
        hiX: number,
        hiY: number
      ) => {
        renderSvgDiffCalls.push([loX, loY, hiX, hiY])
        return createPatchableSvg(`${loX},${loY},${hiX},${hiY}`)
      },
      svg_data: vi.fn(() => createUniformPageTypstSvg(
        fakeSession.pageCount,
        240,
        fakeSession.doc_height
      ))
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })
    renderers.push(renderer)
    const viewportWindow = {
      loX: 0,
      loY: 0,
      hiX: 240,
      hiY: 180
    }

    await renderer.applyFrame(
      {
        sourceRevision: 1,
        pageCount: 1,
        frameKind: 'new',
        frameBase64: btoa('new,one-page'),
        byteLength: 'new,one-page'.length
      },
      viewportWindow
    )
    await renderer.applyFrame(
      {
        sourceRevision: 2,
        pageCount: 2,
        frameKind: 'diff-v1',
        frameBase64: btoa('diff-v1,two-pages'),
        byteLength: 'diff-v1,two-pages'.length
      },
      viewportWindow
    )
    await renderer.applyFrame(
      {
        sourceRevision: 3,
        pageCount: 1,
        frameKind: 'diff-v1',
        frameBase64: btoa('diff-v1,one-page'),
        byteLength: 'diff-v1,one-page'.length
      },
      viewportWindow
    )

    expect(renderSvgDiffCalls).toEqual([[0, 0, 240, 180]])
    expect(fakeRenderer.svg_data).toHaveBeenCalledTimes(2)
  })

  test('converts the visible document viewport into a clamped typst render window', () => {
    const renderWindow = createIncrementalSvgRenderWindowForViewport({
      viewport: {
        scrollLeft: 20,
        scrollTop: 100,
        clientWidth: 400,
        clientHeight: 300
      },
      documentSize: {
        width: 200,
        height: 1000
      },
      renderedClientWidth: 400,
      overscanPx: 40
    })

    expect(renderWindow).toEqual({
      loX: 0,
      loY: 30,
      hiX: 200,
      hiY: 220
    })
  })
})

function readRenderedPageMarkup(rootElement: HTMLElement): Array<{
  text: string
  uses: number
  shapes: number
}> {
  return [...rootElement.querySelectorAll('.typst-page')].map((page) => ({
    text: page.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    uses: page.querySelectorAll('use').length,
    shapes: page.querySelectorAll('circle, ellipse, image, line, path, polygon, polyline, rect')
      .length
  }))
}
