// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'

import { createIncrementalSvgDomRenderer } from
  '../../../../../packages/editor/src/preview/incremental-svg-dom-renderer'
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

describe('Document editing stress regression', () => {
  const renderers: Array<{ dispose(): void }> = []
  const sidecars: Array<{ dispose(): void }> = []

  afterEach(() => {
    for (const renderer of renderers.splice(0)) renderer.dispose()
    for (const sidecar of sidecars.splice(0)) sidecar.dispose()
  })

  test('keeps complete pages through blank, failed, recovered, and paginated revisions', async () => {
    const plainDocument =
      '#set page(width: 220pt, height: 120pt, margin: 10pt)\n' +
      'First page.\n#pagebreak()\nSecond page.\n'
    const recoveredDocument = plainDocument.replace('Second page.', 'Recovered second page.')
    const deckPrelude =
      '#import "@preview/touying:0.7.3": *\n' +
      '#import themes.simple: *\n' +
      '#show: simple-theme.with(\n' +
      '  aspect-ratio: "16-9",\n' +
      '  config-page(width: 320pt, height: 180pt),\n' +
      ')\n' +
      '#set text(size: 12pt)\n' +
      '= Stress Deck\n'
    const deck = deckPrelude + createSlides(4)
    const deckWithEdit = deck.replace('Slide 2 body.', 'Slide 2 body after editing.')
    const deckWithAddedSlide = `${deckWithEdit}\n== Added Slide\nAdded body.\n`
    const deckWithRemovedSlide = deckWithAddedSlide.replace(
      '== Slide 3\nSlide 3 body.\n\n',
      ''
    )
    const initialWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: plainDocument }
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

    const revisions: Array<{ contents: string; compiles: boolean }> = [
      { contents: plainDocument, compiles: true },
      { contents: '', compiles: true },
      { contents: recoveredDocument, compiles: true },
      { contents: '#rect[unclosed', compiles: false },
      { contents: deck, compiles: true },
      { contents: deckWithEdit, compiles: true },
      { contents: deckWithAddedSlide, compiles: true },
      { contents: deckWithRemovedSlide, compiles: true },
      { contents: '#show: simple-theme.with(', compiles: false },
      { contents: '', compiles: true },
      { contents: 'Final recovered document.', compiles: true }
    ]
    const successfulPageCounts: number[] = []

    for (const [index, revision] of revisions.entries()) {
      const workspace = {
        ...initialWorkspace,
        sourceRevision: initialWorkspace.sourceRevision + index,
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents: revision.contents
          }
        }
      }
      const compile = sidecar.compileToIncrementalSvgFrame({
        workspace,
        full: index === 0
      })

      if (!revision.compiles) {
        const previousMarkup = rootElement.innerHTML
        await expect(compile).rejects.toThrow()
        expect(rootElement.innerHTML).toBe(previousMarkup)
        continue
      }

      const result = await renderer.applyFrame(await compile)
      const pages = [...rootElement.querySelectorAll('.typst-page')]
      successfulPageCounts.push(result.pageCount)

      expect(rootElement.querySelector('svg')).not.toBeNull()
      expect(pages).toHaveLength(result.pageCount)
      expect(pages.every((page) => page.childElementCount > 0)).toBe(true)
    }

    expect(successfulPageCounts.slice(0, 3)).toEqual([2, 1, 2])
    expect(successfulPageCounts[3]).toBeGreaterThan(4)
    expect(successfulPageCounts[5]).toBe(successfulPageCounts[3] + 1)
    expect(successfulPageCounts[6]).toBe(successfulPageCounts[3])
    expect(successfulPageCounts.slice(-2)).toEqual([1, 1])
  }, 60_000)
})

function createSlides(count: number): string {
  return Array.from(
    { length: count },
    (_, index) => `== Slide ${index + 1}\nSlide ${index + 1} body.\n`
  ).join('\n')
}
