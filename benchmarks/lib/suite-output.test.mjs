import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BENCHMARK_RESULT_PREFIX } from './report.mjs'
import { createBenchmarkSuiteOutputParser } from './suite-output.mjs'

test('separates benchmark protocol records from human output across chunks', () => {
  let output = ''
  const results = []
  const parser = createBenchmarkSuiteOutputParser({
    onOutput: (chunk) => {
      output += chunk
    },
    onResult: (result) => {
      results.push(result)
    }
  })

  parser.push('progress 1\nTYLINA_BENCH')
  parser.push('MARK_RESULT {"fixture":"paper"}\nprogress 2')
  parser.finish()

  assert.equal(output, 'progress 1\nprogress 2')
  assert.deepEqual(results, [{ fixture: 'paper' }])
  assert.doesNotMatch(output, new RegExp(BENCHMARK_RESULT_PREFIX, 'u'))
})
