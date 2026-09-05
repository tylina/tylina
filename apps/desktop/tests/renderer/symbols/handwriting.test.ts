import { describe, expect, test } from 'vitest'

import { uniqueCandidateNames } from '../../../../../packages/editor/src/symbols/handwriting'

describe('symbol handwriting candidates', () => {
  test('keeps recognizer order while removing duplicate symbol names', () => {
    expect(uniqueCandidateNames([
      { names: ['alpha', 'Alpha'] },
      { names: ['alpha', 'aleph'] }
    ])).toEqual(['alpha', 'Alpha', 'aleph'])
  })
})
