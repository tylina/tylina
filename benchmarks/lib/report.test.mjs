import assert from 'node:assert/strict'
import test from 'node:test'

import {
  BENCHMARK_RESULT_PREFIX,
  formatBenchmarkComparison,
  readBenchmarkResultLine
} from './report.mjs'

test('readBenchmarkResultLine accepts prefixed runner output', () => {
  const result = { suite: 'sidecar', fixture: 'small' }
  assert.deepEqual(
    readBenchmarkResultLine(`stdout ${BENCHMARK_RESULT_PREFIX}${JSON.stringify(result)}`),
    result
  )
  assert.equal(readBenchmarkResultLine('ordinary output'), null)
})

test('formatBenchmarkComparison compares matching fixture revisions', () => {
  const summary = (p50, p95) => ({ unit: 'ms', count: 5, p50, p95 })
  const baseline = {
    schemaVersion: 1,
    results: [{
      suite: 'renderer',
      fixture: 'small',
      profile: 'release',
      sourceSha256: 'same',
      metrics: { patch: summary(10, 20) }
    }]
  }
  const current = {
    schemaVersion: 1,
    results: [{
      suite: 'renderer',
      fixture: 'small',
      profile: 'release',
      sourceSha256: 'same',
      metrics: { patch: summary(12, 18) }
    }]
  }
  assert.deepEqual(formatBenchmarkComparison(current, baseline), [
    'renderer/small/patch: p50 +20.0%, p95 -10.0%'
  ])
})

test('formatBenchmarkComparison does not compare different result variants', () => {
  const summary = { unit: 'ms', count: 5, p50: 12, p95: 18 }
  const baseline = {
    schemaVersion: 1,
    results: [{
      suite: 'sidecar',
      fixture: 'small',
      variant: 'memory',
      profile: 'release',
      sourceSha256: 'same',
      metrics: { compile: summary }
    }]
  }
  const current = {
    schemaVersion: 1,
    results: [{
      suite: 'sidecar',
      fixture: 'small',
      variant: 'filesystem',
      profile: 'release',
      sourceSha256: 'same',
      metrics: { compile: summary }
    }]
  }
  assert.deepEqual(formatBenchmarkComparison(current, baseline), [])
})

test('formatBenchmarkComparison skips trace-capture reports', () => {
  const report = {
    schemaVersion: 1,
    configuration: { trace: true },
    results: []
  }
  assert.deepEqual(formatBenchmarkComparison(report, report), [
    'trace capture changes timing; skipping comparison'
  ])
})
