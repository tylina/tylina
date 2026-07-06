// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'
import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  createIncrementalSvgDomRenderer,
  createIncrementalSvgRenderWindowForViewport
} from './incremental-svg-dom-renderer'

const repoRootPath = decodeURIComponent(new URL('../../../../../', import.meta.url).pathname)
  .replace(/^\/@fs/, '')
const mainFilePath = '/workspace/main.typ'
const sidecarCommand = process.env.TYLINA_TINYMIST_SIDECAR
  ?? resolve(repoRootPath, 'target/debug/tylina-tinymist')
const rendererWasm = readFileSync(
  resolve(repoRootPath, 'local/typst.ts/packages/renderer/pkg/typst_ts_renderer_bg.wasm')
)

function createPatchableSvg(dataWindow = ''): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="480" data-window="${dataWindow}"><defs class="glyph"></defs><defs class="clip-path"></defs><style data-reuse="1"></style><g data-key="page"><rect width="1" height="1"/></g></svg>`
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
        return '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"></svg>'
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
      frameKind: 'new',
      frameBase64: btoa('new,frame'),
      byteLength: 'new,frame'.length
    })

    expect(renderSvgDiffCalls).toEqual([[0, 120, 240, 360]])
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
      manipulate_data: () => {
        manipulateDataCalls.push('merge')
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

    expect(manipulateDataCalls).toEqual(['merge'])
    expect(renderSvgDiffCalls).toEqual([
      [0, 0, 240, 180],
      [0, 160, 240, 360]
    ])
    expect(rootElement.querySelector('svg')).toBe(svgElementBeforeViewportRender)
  })

  test('renders a full window once when an incremental frame changes document layout', async () => {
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
      }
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
        frameKind: 'new',
        frameBase64: btoa('new,one-page'),
        byteLength: 'new,one-page'.length
      },
      viewportWindow
    )
    await renderer.applyFrame(
      {
        sourceRevision: 2,
        frameKind: 'diff-v1',
        frameBase64: btoa('diff-v1,two-pages'),
        byteLength: 'diff-v1,two-pages'.length
      },
      viewportWindow
    )
    await renderer.applyFrame(
      {
        sourceRevision: 3,
        frameKind: 'diff-v1',
        frameBase64: btoa('diff-v1,one-page'),
        byteLength: 'diff-v1,one-page'.length
      },
      viewportWindow
    )

    expect(renderSvgDiffCalls[0]).toEqual([0, 0, 240, 180])
    expect(renderSvgDiffCalls[1]?.[0]).toBe(0)
    expect(renderSvgDiffCalls[1]?.[1]).toBe(0)
    expect(renderSvgDiffCalls[1]?.[2]).toBeGreaterThan(1e20)
    expect(renderSvgDiffCalls[1]?.[3]).toBeGreaterThan(1e20)
    expect(renderSvgDiffCalls[2]?.[0]).toBe(0)
    expect(renderSvgDiffCalls[2]?.[1]).toBe(0)
    expect(renderSvgDiffCalls[2]?.[2]).toBeGreaterThan(1e20)
    expect(renderSvgDiffCalls[2]?.[3]).toBeGreaterThan(1e20)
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
