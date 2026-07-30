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
      'pasteRendererSamples:recover-incremental-session': countSummary(2)
    }
  })

  assert.ok(lines.some((line) => line.startsWith('inputPreview:')))
  assert.ok(lines.some(
    (line) =>
      line.startsWith('pasteSidecarTotal:compileToIncrementalSvgFrame:')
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
