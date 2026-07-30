import assert from 'node:assert/strict'
import { test } from 'node:test'

import { formatElectronResultSummary } from './human-output.mjs'

test('prints a focused Electron summary and explicit correctness maxima', () => {
  const lines = formatElectronResultSummary({
    fixtureName: 'Paper',
    fixture: 'paper',
    pages: 12,
    domElements: 4_000,
    metrics: {
      inputPreview: durationSummary(12),
      'pasteSidecarTotal:compileToIncrementalSvgFrame': durationSummary(4),
      diagnosticOnly: durationSummary(999),
      inputLateStalePreviewStateEvents: countSummary(0),
      pasteLateStalePreviewStateEvents: countSummary(1),
      slidesModeArrowFocusRetained: countSummary(1),
      slidesModeArrowSourceLensReached: countSummary(1),
      processTreeRss: {
        unit: 'bytes',
        count: 5,
        min: 500 * 1024 * 1024,
        max: 650 * 1024 * 1024,
        mean: 570 * 1024 * 1024,
        p50: 560 * 1024 * 1024,
        p95: 640 * 1024 * 1024
      },
      'pasteRendererSamples:recover-incremental-session': countSummary(2)
    }
  })

  assert.ok(lines.some((line) => line.startsWith('inputPreview:')))
  assert.ok(lines.some(
    (line) =>
      line.startsWith('pasteSidecarTotal:compileToIncrementalSvgFrame:')
  ))
  assert.ok(lines.includes(
    'processTreeRss: n=5, p50=560.0MiB, p95=640.0MiB, ' +
    'min=500.0MiB, max=650.0MiB'
  ))
  assert.ok(lines.every((line) => !line.startsWith('diagnosticOnly:')))
  assert.ok(lines.includes(
    'correctness: lateStalePreviewMax=1, incrementalRecoveryMax=2, ' +
    'slidesArrowFocus=1, slidesArrowLens=1'
  ))
})

function durationSummary(value) {
  return {
    unit: 'ms',
    count: 1,
    min: value,
    max: value,
    mean: value,
    p50: value,
    p95: value
  }
}

function countSummary(value) {
  return {
    unit: 'count',
    count: 1,
    min: value,
    max: value,
    mean: value,
    p50: value,
    p95: value
  }
}
