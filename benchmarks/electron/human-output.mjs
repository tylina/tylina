import { formatDurationSummary } from '../lib/statistics.mjs'

const SUMMARY_DURATION_METRICS = [
  'inputCanonicalAccept',
  'inputPreview',
  'inputFeedback',
  'burstInputFinalCanonicalAccept',
  'burstInputPreview',
  'burstBackspaceFinalCanonicalAccept',
  'burstBackspacePreview',
  'pastePreview',
  'imePreeditPreview',
  'imeCommitPreview',
  'selectionRange',
  'selectionBoxes',
  'pointerDragSettledRangeAfterLastMove',
  'symbolPaletteReady',
  'symbolInsertionCanonicalAccept',
  'symbolInsertionPreview',
  'inputRendererTotal:total',
  'pasteRendererTotal:total',
  'pasteSidecarTotal:compileToIncrementalSvgFrame',
  'mainSidecar:compileToIncrementalSvgFrame'
]

export function formatElectronResultSummary(result) {
  const lines = [
    '',
    `${result.fixtureName} (${result.fixture}, real Electron)`,
    `pages=${result.pages}, domElements=${result.domElements}`
  ]

  for (const name of SUMMARY_DURATION_METRICS) {
    const summary = result.metrics[name]
    if (summary?.unit === 'ms') {
      lines.push(`${name}: ${formatDurationSummary(summary)}`)
    }
  }

  const lateStalePreviewMaximum = maximumMetricValue(
    result.metrics,
    (name) => name.endsWith('LateStalePreviewStateEvents')
  )
  const incrementalRecoveryMaximum = maximumMetricValue(
    result.metrics,
    (name) => name.endsWith('RendererSamples:recover-incremental-session')
  )
  lines.push(
    'correctness: ' +
    `lateStalePreviewMax=${lateStalePreviewMaximum}, ` +
    `incrementalRecoveryMax=${incrementalRecoveryMaximum}, ` +
    `slidesArrowFocus=${result.metrics.slidesModeArrowFocusRetained?.max ?? 0}, ` +
    `slidesArrowLens=${result.metrics.slidesModeArrowSourceLensReached?.max ?? 0}`
  )
  return lines
}

function maximumMetricValue(metrics, matches) {
  return Object.entries(metrics)
    .filter(([name]) => matches(name))
    .reduce((maximum, [, summary]) => Math.max(maximum, summary.max ?? 0), 0)
}
