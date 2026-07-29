import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createSymbolPalettePerformanceResult
} from './symbol-palette-performance.mjs'

test('reports real Symbol Picker readiness and repeated insertions', () => {
  const result = createSymbolPalettePerformanceResult({
    browserVersion: { product: 'Chrome/1' },
    measurement: {
      paletteReadyMs: 50,
      insertions: [
        {
          canonicalAcceptMs: 4,
          previewMs: 12,
          revisionDelta: 1
        },
        {
          canonicalAcceptMs: 6,
          previewMs: 18,
          revisionDelta: 1
        }
      ],
      dimensions: { pages: 1, domElements: 100 }
    },
    environment: {
      electronMode: 'preview',
      profile: 'release',
      sampleCount: 2
    }
  })

  assert.equal(
    result.variant,
    'electron-preview-release-sidecar-symbol-palette'
  )
  assert.equal(result.fixture, 'symbol-palette-empty-draft')
  assert.equal(result.metrics.symbolPaletteReady.p50, 50)
  assert.equal(result.metrics.symbolInsertionCanonicalAccept.p50, 5)
  assert.equal(result.metrics.symbolInsertionPreview.p95, 17.7)
  assert.equal(result.metrics.symbolInsertionRevisionDelta.min, 1)
  assert.equal(result.metrics.symbolInsertionRevisionDelta.max, 1)
})
