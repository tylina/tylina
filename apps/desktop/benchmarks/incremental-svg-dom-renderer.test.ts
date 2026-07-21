// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'

import { createIncrementalSvgDomRenderer } from
  '../src/renderer/src/preview/incremental-svg-dom-renderer'
import { readMissingLocalSvgReferenceIds } from
  '../src/renderer/src/preview/typst-svg-dom'

const benchmarkEnabled = process.env.TYLINA_RENDER_BENCHMARK === '1'
const repoRootPath = decodeURIComponent(new URL('../../../', import.meta.url).pathname)
  .replace(/^\/@fs/u, '')
const sidecarCommand = process.env.TYLINA_TINYMIST_SIDECAR ?? resolve(
  repoRootPath,
  `target/release/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`
)
const requireFromBenchmark = createRequire(import.meta.url)
const rendererWasm = readFileSync(
  requireFromBenchmark.resolve('@myriaddreamin/typst-ts-renderer/wasm')
)
const sampleCount = readSampleCount(process.env.TYLINA_RENDER_BENCHMARK_SAMPLES)
const mainFilePath = '/workspace/main.typ'
const fixtures = [
  {
    name: 'multipage',
    path: '../tests/fixtures/performance/multipage.typ',
    editMarker: 'Multipage edit target',
    minimumPages: 12
  },
  {
    name: 'paper',
    path: '../tests/fixtures/performance/paper.typ',
    editMarker: 'Performance paper edit target',
    minimumPages: 15
  },
  {
    name: 'touying',
    path: '../tests/fixtures/performance/touying.typ',
    editMarker: 'Touying deck edit target',
    minimumPages: 12
  }
] as const

const renderers: Array<{ dispose(): void }> = []
const sidecars: Array<{ dispose(): void }> = []

afterEach(() => {
  for (const renderer of renderers.splice(0)) renderer.dispose()
  for (const sidecar of sidecars.splice(0)) sidecar.dispose()
  document.body.replaceChildren()
})

describe.skipIf(!benchmarkEnabled)('incremental SVG DOM renderer performance', () => {
  test.each(fixtures)(
    'reports production renderer p50/p95 for $name',
    async (fixture) => {
      const source = readFileSync(new URL(fixture.path, import.meta.url), 'utf8')
      const editedSource = insertBeforeMarker(source, fixture.editMarker, 'Warm ')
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
      document.body.append(rootElement)
      const renderer = await createIncrementalSvgDomRenderer({
        rootElement,
        wasmModule: rendererWasm
      })
      renderers.push(renderer)

      const initialFrame = await sidecar.compileToIncrementalSvgFrame({
        workspace,
        full: true
      })
      const initialResult = await renderer.applyFrame(initialFrame)
      expect(initialResult.pageCount).toBeGreaterThanOrEqual(fixture.minimumPages)

      const warmFrame = await sidecar.compileToIncrementalSvgFrame({
        workspace,
        full: false
      })
      await renderer.applyFrame(warmFrame)

      const compileDurations: number[] = []
      const renderDurations: number[] = []
      const referenceScanDurations: number[] = []
      let result = initialResult

      for (let index = 0; index < sampleCount; index += 1) {
        const contents = index % 2 === 0 ? editedSource : source
        const revisionWorkspace = {
          ...workspace,
          sourceRevision: index + 1,
          files: {
            [mainFilePath]: { path: mainFilePath, contents }
          }
        }
        const compileStartedAt = performance.now()
        const frame = await sidecar.compileToIncrementalSvgFrame({
          workspace: revisionWorkspace,
          full: false
        })
        compileDurations.push(performance.now() - compileStartedAt)

        const renderStartedAt = performance.now()
        result = await renderer.applyFrame(frame)
        renderDurations.push(performance.now() - renderStartedAt)
      }
      for (let index = 0; index < sampleCount; index += 1) {
        const scanStartedAt = performance.now()
        readMissingLocalSvgReferenceIds(rootElement)
        referenceScanDurations.push(performance.now() - scanStartedAt)
      }

      expect(result.pageCount).toBeGreaterThanOrEqual(fixture.minimumPages)
      expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(result.pageCount)
      expect(rootElement.querySelectorAll('svg *').length).toBeGreaterThan(100)

      const report = {
        fixture: fixture.name,
        profile: 'release',
        samples: sampleCount,
        sourceBytes: Buffer.byteLength(source, 'utf8'),
        pages: result.pageCount,
        domElements: rootElement.querySelectorAll('svg *').length,
        compileAndIpcMs: summarize(compileDurations),
        rendererApplyFrameMs: summarize(renderDurations),
        referenceScanMs: summarize(referenceScanDurations)
      }
      console.log(`TYLINA_RENDER_BENCHMARK ${JSON.stringify(report)}`)
    },
    180_000
  )
})

function insertBeforeMarker(source: string, marker: string, insert: string): string {
  const offset = source.indexOf(marker)
  if (offset < 0) throw new Error(`Benchmark fixture is missing edit marker: ${marker}`)
  return source.slice(0, offset) + insert + source.slice(offset)
}

function readSampleCount(rawValue: string | undefined): number {
  const parsed = Number.parseInt(rawValue ?? '12', 10)
  if (!Number.isInteger(parsed) || parsed < 5) {
    throw new Error('TYLINA_RENDER_BENCHMARK_SAMPLES must be an integer of at least 5')
  }
  return parsed
}

function summarize(values: readonly number[]): {
  p50: number
  p95: number
  min: number
  max: number
} {
  const sorted = [...values].sort((left, right) => left - right)
  return {
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    min: sorted[0] ?? 0,
    max: sorted.at(-1) ?? 0
  }
}

function percentile(sortedValues: readonly number[], ratio: number): number {
  if (sortedValues.length === 0) throw new Error('Cannot summarize empty samples')
  const rank = ratio * (sortedValues.length - 1)
  const lower = Math.floor(rank)
  const upper = Math.ceil(rank)
  const lowerValue = sortedValues[lower] ?? 0
  const upperValue = sortedValues[upper] ?? lowerValue
  return lowerValue + (upperValue - lowerValue) * (rank - lower)
}
