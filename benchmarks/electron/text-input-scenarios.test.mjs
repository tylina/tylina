import assert from 'node:assert/strict'
import test from 'node:test'

import { assertImeTransition } from './text-input-scenarios.mjs'

test('accepts an IME preedit-to-commit transition without a canonical draft', () => {
  assert.doesNotThrow(() => assertImeTransition({
    baseRevision: 4,
    finalRevision: 4,
    finalSelectionStartOffset: 12,
    finalSelectionEndOffset: 12
  }, {
    baseRevision: 4,
    finalRevision: 5,
    baseSelectionStartOffset: 12,
    baseSelectionEndOffset: 12
  }))
})

test('rejects a canonical preedit or a commit detached from its draft caret', () => {
  assert.throws(() => assertImeTransition({
    baseRevision: 4,
    finalSelectionStartOffset: 12,
    finalSelectionEndOffset: 12
  }, {
    baseRevision: 5,
    baseSelectionStartOffset: 12,
    baseSelectionEndOffset: 12
  }), /changed canonical revision/u)

  assert.throws(() => assertImeTransition({
    baseRevision: 4,
    finalSelectionStartOffset: 12,
    finalSelectionEndOffset: 12
  }, {
    baseRevision: 4,
    baseSelectionStartOffset: 11,
    baseSelectionEndOffset: 11
  }), /did not start from the rendered preedit selection/u)
})
