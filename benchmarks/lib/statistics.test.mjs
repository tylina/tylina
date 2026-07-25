import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createDurationSummary,
  createValueSummary,
  parseSampleCount,
  percentile
} from './statistics.mjs'

test('parseSampleCount uses a meaningful default and rejects undersampling', () => {
  assert.equal(parseSampleCount(undefined), 8)
  assert.equal(parseSampleCount('12'), 12)
  assert.throws(() => parseSampleCount('4'), /at least 5/)
  assert.throws(() => parseSampleCount('invalid'), /at least 5/)
  assert.throws(() => parseSampleCount('5x'), /at least 5/)
})

test('createDurationSummary reports stable interpolated percentiles', () => {
  assert.deepEqual(createDurationSummary([40, 10, 30, 20, 50]), {
    unit: 'ms',
    count: 5,
    min: 10,
    max: 50,
    mean: 30,
    p50: 30,
    p95: 48
  })
})

test('percentile validates its sample and ratio', () => {
  assert.equal(percentile([10, 20], 0.5), 15)
  assert.throws(() => percentile([], 0.5), /empty sample/)
  assert.throws(() => percentile([10], 1.5), /between zero and one/)
})

test('createValueSummary preserves a non-duration unit', () => {
  assert.equal(createValueSummary([100, 200, 300, 400, 500], 'bytes').unit, 'bytes')
  assert.throws(
    () => createValueSummary([1, Number.POSITIVE_INFINITY], 'count'),
    /finite numbers/
  )
})
