import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createAgentEditPerformanceResult,
  formatAgentEditPerformanceSummary
} from './agent-edit-performance.mjs'

test('reports comparable Agent edit modes and correctness metrics', () => {
  const measurement = {
    modes: Object.fromEntries([
      'closed',
      'visibleIdle',
      'visibleStreaming',
      'hiddenStreaming',
      'visibleLongTranscript'
    ].map((mode, modeIndex) => [
      mode,
      createModeSamples(10 + modeIndex)
    ])),
    transcript: {
      sourceCharacters: 1_000_000,
      characters: 120_000,
      elements: 2_000,
      truncated: true,
      omissionNotices: 1,
      messages: 2,
      scrollHeight: 40_000,
      clientHeight: 800,
      bottomDistance: 0
    }
  }
  const result = createAgentEditPerformanceResult({
    fixture: {
      id: 'small',
      name: 'Small document',
      mappingKind: 'text',
      sourceBytes: 100,
      sourceSha256: 'fixture-source'
    },
    browserVersion: { product: 'Chrome/1' },
    dimensions: { pages: 1, domElements: 100 },
    measurement,
    environment: {
      repoRootPath: process.cwd(),
      electronMode: 'preview',
      profile: 'release',
      sampleCount: 5
    }
  })

  assert.equal(
    result.variant,
    'electron-preview-release-sidecar-agent-edit-ab'
  )
  assert.equal(
    result.metrics.closedBurstInputFinalCanonicalAccept.p50,
    10
  )
  assert.equal(
    result.metrics.hiddenStreamingBurstInputFinalCanonicalAccept.p50,
    13
  )
  assert.equal(
    result.metrics.visibleLongTranscriptLateStalePreviewStateEvents.max,
    0
  )
  const lines = formatAgentEditPerformanceSummary(result)
  assert.ok(lines.some((line) => line.startsWith('visibleStreaming:')))
  assert.ok(lines.some((line) => line.startsWith('hiddenStreaming:')))
  assert.ok(lines.some((line) => line.includes('lateStalePreviewMax=0')))
})

function createModeSamples(durationMs) {
  const sourceSample = {
    baseRevision: 2,
    finalRevision: 6,
    finalCanonicalAcceptMs: durationMs,
    previewMs: durationMs + 10,
    lateStalePreviewStateEvents: 0
  }
  const imeDraft = {
    baseRevision: 10,
    finalRevision: 10,
    previewMs: durationMs + 5,
    lateStalePreviewStateEvents: 0
  }
  const imeCommit = {
    baseRevision: 10,
    finalRevision: 11,
    previewMs: durationMs + 7,
    lateStalePreviewStateEvents: 0
  }
  return {
    burstInsert: Array.from({ length: 5 }, () => ({ ...sourceSample })),
    burstRemove: Array.from({ length: 5 }, () => ({ ...sourceSample })),
    selection: Array.from({ length: 5 }, () => ({
      rangeMs: durationMs + 1,
      boxesMs: durationMs + 2
    })),
    ime: Array.from({ length: 5 }, () => ({
      draft: { ...imeDraft },
      commit: { ...imeCommit }
    }))
  }
}
