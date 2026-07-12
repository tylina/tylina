import { describe, expect, test } from 'vitest'

import { summarizeProfilingReport } from '../../../src/renderer/src/profiling/model'

describe('profiling model', () => {
  test('summarizes the real Tinymist trace envelope', () => {
    expect(summarizeProfilingReport({
      messages: [
        { id: 0, result: { tracingData: 'trace' } },
        { method: 'tinymistExt/diagnostics', params: { main: [{}, {}] } }
      ],
      stderr: 'log'
    })).toEqual({ traceBytes: 5, diagnosticCount: 2, stderrBytes: 3 })
  })

  test('surfaces Tinymist trace errors', () => {
    expect(() => summarizeProfilingReport({
      messages: [{ id: 0, error: { message: 'trace unavailable' } }]
    })).toThrow('trace unavailable')
  })
})
