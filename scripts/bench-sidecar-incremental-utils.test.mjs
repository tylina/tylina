import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createDurationSummary,
  formatDurationSummary,
  parseSampleCount
} from './bench-sidecar-incremental-utils.mjs'

test('summarizes benchmark durations with p50 and p95', () => {
  assert.deepEqual(createDurationSummary([40, 10, 30, 20]), {
    count: 4,
    minMs: 10,
    maxMs: 40,
    p50Ms: 25,
    p95Ms: 38.5
  })
})

test('formats benchmark summaries with sample count and percentiles', () => {
  assert.equal(
    formatDurationSummary(createDurationSummary([1, 2, 10])),
    'n=3, p50=2.0ms, p95=9.2ms, min=1.0ms, max=10.0ms'
  )
})

test('parses sample count from the environment with a safe default', () => {
  assert.equal(parseSampleCount(undefined), 1)
  assert.equal(parseSampleCount(''), 1)
  assert.equal(parseSampleCount('3'), 3)
  assert.equal(parseSampleCount('0'), 1)
  assert.equal(parseSampleCount('-2'), 1)
  assert.equal(parseSampleCount('2.7'), 2)
})
