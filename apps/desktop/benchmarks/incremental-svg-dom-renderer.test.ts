// @vitest-environment happy-dom

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'

import {
  createWorkspaceState
} from '@tylina/document-intelligence'
import {
  createTinymistSidecarClient
} from '@tylina/document-intelligence/node'
import {
  createDurationSummary,
  parseSampleCount,
  type ValueSummary
} from '../../../benchmarks/lib/statistics.mjs'

import {
  createIncrementalSvgDomRenderer
} from '../../../packages/editor/src/preview/incremental-svg-dom-renderer'
import type {
  IncrementalSvgDomPerformanceSample,
  IncrementalSvgDomRenderPhase
} from '../../../packages/editor/src/preview/incremental-svg-performance'
import {
  readMissingLocalSvgReferenceIds
} from '../../../packages/editor/src/preview/typst-svg-dom'
import { findRepoRootPath } from '../../../tests/repo-root'

interface BenchmarkFixture {
  id: string
  name: string
  path: string
  editMarker: string
  minimumPages: number
  mappingKind: string
}

const benchmarkEnabled = process.env.TYLINA_RENDER_BENCHMARK === '1'
const repoRootPath = findRepoRootPath()
const sidecarCommand = process.env.TYLINA_TINYMIST_SIDECAR ?? resolve(
  repoRootPath,
  `target/release/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`
)
const requireFromBenchmark = createRequire(import.meta.url)
const rendererWasm = readFileSync(
  requireFromBenchmark.resolve('@myriaddreamin/typst-ts-renderer/wasm')
)
const sampleCount = parseSampleCount(process.env.TYLINA_BENCH_SAMPLES)
const selectedFixtureIds = readSelectedFixtureIds(process.env.TYLINA_BENCH_FIXTURES)
const mainFilePath = '/workspace/main.typ'
const fixtures = readFixtures().filter(
  (fixture) => selectedFixtureIds.length === 0 || selectedFixtureIds.includes(fixture.id)
)
const resultPrefix = 'TYLINA_BENCHMARK_RESULT '
const incrementalGlyphSamples =
  '天地玄黄宇宙洪荒日月盈昃辰宿列张寒来暑往秋收冬藏闰余成岁律吕调阳' +
  '云腾致雨露结为霜金生丽水玉出昆冈剑号巨阙珠称夜光果珍李柰菜重芥姜'

const renderers: Array<{ dispose(): void }> = []
const sidecars: Array<{ dispose(): void }> = []

afterEach(() => {
  for (const renderer of renderers.splice(0)) renderer.dispose()
  for (const sidecar of sidecars.splice(0)) sidecar.dispose()
  document.body.replaceChildren()
})

describe.skipIf(!benchmarkEnabled)('incremental SVG DOM renderer performance', () => {
  test.each(fixtures)(
    'reports production renderer phases for $id',
    async (fixture) => {
      const source = readFileSync(resolve(repoRootPath, fixture.path), 'utf8')
      const editedSource = insertBeforeUniqueMarker(source, fixture.editMarker, 'x')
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
      const phaseDurations = new Map<IncrementalSvgDomRenderPhase, number[]>()
      const newGlyphPhaseDurations =
        new Map<IncrementalSvgDomRenderPhase, number[]>()
      let activePhaseDurations: Map<IncrementalSvgDomRenderPhase, number[]> | null = null
      const performanceObserver = (sample: IncrementalSvgDomPerformanceSample): void => {
        if (!activePhaseDurations) return
        const durations = activePhaseDurations.get(sample.phase) ?? []
        durations.push(sample.durationMs)
        activePhaseDurations.set(sample.phase, durations)
      }
      const renderer = await createIncrementalSvgDomRenderer({
        rootElement,
        wasmModule: rendererWasm,
        performanceObserver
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
      const newGlyphCompileDurations: number[] = []
      const newGlyphRenderDurations: number[] = []
      const fullReferenceAuditDurations: number[] = []
      let result = initialResult

      activePhaseDurations = phaseDurations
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
      activePhaseDurations = newGlyphPhaseDurations

      for (let index = 0; index < sampleCount; index += 1) {
        const glyph = incrementalGlyphSamples.at(
          index % incrementalGlyphSamples.length
        )!
        const contents = insertBeforeUniqueMarker(source, fixture.editMarker, glyph)
        const revisionWorkspace = {
          ...workspace,
          sourceRevision: sampleCount + index + 1,
          files: {
            [mainFilePath]: { path: mainFilePath, contents }
          }
        }
        const compileStartedAt = performance.now()
        const frame = await sidecar.compileToIncrementalSvgFrame({
          workspace: revisionWorkspace,
          full: false
        })
        newGlyphCompileDurations.push(performance.now() - compileStartedAt)

        const renderStartedAt = performance.now()
        result = await renderer.applyFrame(frame)
        newGlyphRenderDurations.push(performance.now() - renderStartedAt)
      }
      activePhaseDurations = null

      for (let index = 0; index < sampleCount; index += 1) {
        const auditStartedAt = performance.now()
        readMissingLocalSvgReferenceIds(rootElement)
        fullReferenceAuditDurations.push(performance.now() - auditStartedAt)
      }

      expect(result.pageCount).toBeGreaterThanOrEqual(fixture.minimumPages)
      expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(result.pageCount)
      expect(rootElement.querySelectorAll('svg *').length).toBeGreaterThan(100)

      const metrics: Record<string, ValueSummary> = {
        compileAndIpc: createDurationSummary(compileDurations),
        applyFrame: createDurationSummary(renderDurations),
        newGlyphCompileAndIpc: createDurationSummary(newGlyphCompileDurations),
        newGlyphApplyFrame: createDurationSummary(newGlyphRenderDurations),
        fullReferenceAudit: createDurationSummary(fullReferenceAuditDurations)
      }
      for (const [phase, durations] of phaseDurations) {
        metrics[`phase:${phase}`] = createDurationSummary(durations)
      }
      for (const [phase, durations] of newGlyphPhaseDurations) {
        metrics[`newGlyphPhase:${phase}`] = createDurationSummary(durations)
      }

      const resultPayload = {
        schemaVersion: 1,
        suite: 'renderer',
        variant: 'happy-dom',
        profile: process.env.TYLINA_BENCH_PROFILE ?? 'release',
        environment: 'happy-dom',
        fixture: fixture.id,
        fixtureName: fixture.name,
        mappingKind: fixture.mappingKind,
        samples: sampleCount,
        sourceBytes: Buffer.byteLength(source, 'utf8'),
        sourceSha256: createHash('sha256').update(source).digest('hex'),
        pages: result.pageCount,
        domElements: rootElement.querySelectorAll('svg *').length,
        metrics
      }
      console.log(`${resultPrefix}${JSON.stringify(resultPayload)}`)
    },
    180_000
  )
})

function readFixtures(): BenchmarkFixture[] {
  const catalogPath = resolve(repoRootPath, 'benchmarks/fixtures.json')
  return JSON.parse(readFileSync(catalogPath, 'utf8')) as BenchmarkFixture[]
}

function insertBeforeUniqueMarker(source: string, marker: string, insert: string): string {
  const offset = source.indexOf(marker)
  if (offset < 0) throw new Error(`Benchmark fixture is missing edit marker: ${marker}`)
  if (source.indexOf(marker, offset + 1) >= 0) {
    throw new Error(`Benchmark fixture contains edit marker more than once: ${marker}`)
  }
  return source.slice(0, offset) + insert + source.slice(offset)
}

function readSelectedFixtureIds(rawValue: string | undefined): string[] {
  return rawValue
    ?.split(',')
    .map((value) => value.trim())
    .filter(Boolean) ?? []
}
