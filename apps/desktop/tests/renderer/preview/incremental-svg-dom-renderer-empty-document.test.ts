// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'

import { createIncrementalSvgDomRenderer } from
  '../../../src/renderer/src/preview/incremental-svg-dom-renderer'

const repoRootPath = decodeURIComponent(new URL('../../../../../', import.meta.url).pathname)
  .replace(/^\/@fs/, '')
const mainFilePath = '/workspace/main.typ'
const sidecarCommand = process.env.TYLINA_TINYMIST_SIDECAR
  ?? resolve(repoRootPath, 'target/debug/tylina-tinymist')
const requireFromTest = createRequire(import.meta.url)
const rendererWasm = readFileSync(
  requireFromTest.resolve('@myriaddreamin/typst-ts-renderer/wasm')
)

describe('incremental SVG DOM renderer empty documents', () => {
  const renderers: Array<{ dispose(): void }> = []
  const sidecars: Array<{ dispose(): void }> = []

  afterEach(() => {
    for (const renderer of renderers.splice(0)) renderer.dispose()
    for (const sidecar of sidecars.splice(0)) sidecar.dispose()
  })

  test('parses a full SVG fallback whose embedded script is not valid XML text', async () => {
    const fakeSession = {
      doc_width: 200,
      doc_height: 100,
      pages_info: {
        page_count: 1,
        page: () => ({ width_pt: 200, height_pt: 100 })
      },
      free() {}
    }
    const fullSvg =
      '<svg xmlns="http://www.w3.org/2000/svg">' +
      '<stylesheet data-name="not-a-style-tag"/>' +
      '<g class="typst-page" data-page-width="200" data-page-height="100">' +
      '<text>restored</text></g><script>if (a && b) { ready() }</script></svg>'
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: () => '',
      svg_data: () => fullSvg
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })
    renderers.push(renderer)

    const result = await renderer.applyFrame({
      sourceRevision: 1,
      frameKind: 'new',
      frameBase64: btoa('new,script-fallback'),
      byteLength: 'new,script-fallback'.length
    })

    expect(result.pageCount).toBe(1)
    expect(rootElement.querySelector('.typst-page')?.textContent).toBe('restored')
    expect(rootElement.querySelector('script')?.textContent).toContain('a && b')
  })

  test('renders a real document after deleting its complete source', async () => {
    const firstWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]:
          '#set page(width: 220pt, height: 120pt, margin: 10pt)\nDelete this text.'
      }
    })
    const emptyWorkspace = {
      ...firstWorkspace,
      sourceRevision: firstWorkspace.sourceRevision + 1,
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: ''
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
    await renderer.applyFrame(firstFrame)
    const emptyFrame = await sidecar.compileToIncrementalSvgFrame({
      workspace: emptyWorkspace,
      full: false
    })
    const result = await renderer.applyFrame(emptyFrame)

    expect(result.pageCount).toBe(1)
    expect(rootElement.querySelector('svg')).not.toBeNull()
    expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(1)
  }, 60_000)

  test('renders a real document whose initial source is empty', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '' }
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

    const frame = await sidecar.compileToIncrementalSvgFrame({
      workspace,
      full: true
    })
    const result = await renderer.applyFrame(frame)

    expect(result.pageCount).toBe(1)
    expect(rootElement.querySelector('svg')).not.toBeNull()
    expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(1)
  }, 60_000)
})
