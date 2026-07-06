// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'
import { createWorkspaceState } from '@tylina/document-intelligence'

import { createIncrementalSvgDomRenderer } from './incremental-svg-dom-renderer'

const repoRootPath = decodeURIComponent(new URL('../../../../../', import.meta.url).pathname)
  .replace(/^\/@fs/, '')
const mainFilePath = '/workspace/main.typ'
const sidecarCommand = process.env.TYLINA_TINYMIST_SIDECAR
  ?? resolve(repoRootPath, 'target/debug/tylina-tinymist')
const rendererWasm = readFileSync(
  resolve(repoRootPath, 'local/typst.ts/packages/renderer/pkg/typst_ts_renderer_bg.wasm')
)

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
})
