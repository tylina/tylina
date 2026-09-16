import { describe, expect, test } from 'vitest'

import { serializeDocumentEvaluation } from '../../src/export/evaluation'

describe('Eval serialization', () => {
  test('matches Typst CLI JSON pretty-print behavior', async () => {
    await expect(serializeDocumentEvaluation(
      { value: { answer: 42, values: [1, 2] } },
      { evalFormat: 'json', evalPretty: true }
    )).resolves.toBe('{\n  "answer": 42,\n  "values": [\n    1,\n    2\n  ]\n}')
  })

  test('serializes the same bounded value as YAML', async () => {
    await expect(serializeDocumentEvaluation(
      { value: { answer: 42, values: [1, 2] } },
      { evalFormat: 'yaml', evalPretty: false }
    )).resolves.toBe('answer: 42\nvalues:\n- 1\n- 2\n')
  })
})
