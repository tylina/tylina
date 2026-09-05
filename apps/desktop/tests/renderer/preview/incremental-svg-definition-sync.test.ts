// @vitest-environment happy-dom

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'

import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'

import {
  createIncrementalSvgDomRenderer
} from '../../../../../packages/editor/src/preview/incremental-svg-dom-renderer'
import {
  readMissingLocalSvgReferenceIds
} from '../../../../../packages/editor/src/preview/typst-svg-dom'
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

describe('incremental SVG definition synchronization', () => {
  const renderers: Array<{ dispose(): void }> = []
  const sidecars: Array<{ dispose(): void }> = []

  afterEach(() => {
    for (const renderer of renderers.splice(0)) renderer.dispose()
    for (const sidecar of sidecars.splice(0)) sidecar.dispose()
  })

  test('adds new glyphs without introducing missing references or full recovery', async () => {
    const source = readFileSync(
      resolve(repoRootPath, 'apps/desktop/tests/fixtures/performance/paper.typ'),
      'utf8'
    )
    const marker = 'per performance fixture'
    const markerOffset = source.indexOf(marker)
    expect(markerOffset).toBeGreaterThanOrEqual(0)
    const editedSource =
      source.slice(0, markerOffset) + '粘贴' + source.slice(markerOffset)
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const sidecar = createTinymistSidecarClient({
      command: sidecarCommand,
      args: ['--serve'],
      cwd: repoRootPath
    })
    sidecars.push(sidecar)
    const rootElement = document.createElement('div')
    const phases: string[] = []
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      wasmModule: rendererWasm,
      performanceObserver: (sample) => phases.push(sample.phase)
    })
    renderers.push(renderer)

    const initialFrame = await sidecar.compileToIncrementalSvgFrame({
      workspace,
      full: true
    })
    await renderer.applyFrame(initialFrame)

    const initialMissingReferences = new Set(
      readMissingLocalSvgReferenceIds(rootElement)
    )
    phases.length = 0

    const editedFrame = await sidecar.compileToIncrementalSvgFrame({
      workspace: {
        ...workspace,
        sourceRevision: workspace.sourceRevision + 1,
        files: {
          [mainFilePath]: { path: mainFilePath, contents: editedSource }
        }
      },
      full: false
    })
    await renderer.applyFrame(editedFrame)

    expect(new Set(readMissingLocalSvgReferenceIds(rootElement)))
      .toEqual(initialMissingReferences)
    expect(phases).toContain('synchronize-local-definitions')
    expect(phases).not.toContain('recover-svg')
  }, 30_000)
})
