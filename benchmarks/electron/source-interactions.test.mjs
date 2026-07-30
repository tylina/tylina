import assert from 'node:assert/strict'
import test from 'node:test'

import { assertSourceActionResult } from './source-interactions.mjs'

test('accepts an exact collapsed-caret source action', () => {
  assert.doesNotThrow(() => assertSourceActionResult({
    baseRevision: 9,
    finalRevision: 10,
    baseSelectionStartOffset: 14,
    baseSelectionEndOffset: 14,
    finalSelectionStartOffset: 15,
    finalSelectionEndOffset: 15,
    finalObservedPreviewSourceRevision: 10,
    lateStalePreviewStateEvents: 0
  }, {
    expectedCaretDelta: 1,
    expectedRevisionDelta: 1
  }))
})

test('accepts a source-projected preview one revision above canonical input', () => {
  assert.doesNotThrow(() => assertSourceActionResult({
    baseRevision: 9,
    finalRevision: 10,
    baseSelectionStartOffset: 14,
    baseSelectionEndOffset: 14,
    finalSelectionStartOffset: 15,
    finalSelectionEndOffset: 15,
    finalObservedPreviewSourceRevision: 11,
    finalCompileInputVariant: 'inline-markup-source',
    lateStalePreviewStateEvents: 0
  }, {
    expectedCaretDelta: 1,
    expectedRevisionDelta: 1
  }))
})

test('accepts a paste that leaves the inserted source selected', () => {
  assert.doesNotThrow(() => assertSourceActionResult({
    baseRevision: 9,
    finalRevision: 10,
    baseSelectionStartOffset: 14,
    baseSelectionEndOffset: 14,
    finalSelectionStartOffset: 14,
    finalSelectionEndOffset: 16,
    finalObservedPreviewSourceRevision: 10,
    lateStalePreviewStateEvents: 0
  }, {
    expectedSelectionDelta: { start: 0, end: 2 },
    expectedRevisionDelta: 1
  }))
})

test('accepts deleting a selected paste back to its start', () => {
  assert.doesNotThrow(() => assertSourceActionResult({
    baseRevision: 10,
    finalRevision: 11,
    baseSelectionStartOffset: 14,
    baseSelectionEndOffset: 16,
    finalSelectionStartOffset: 14,
    finalSelectionEndOffset: 14,
    finalObservedPreviewSourceRevision: 11,
    lateStalePreviewStateEvents: 0
  }, {
    expectedSelectionDelta: { start: 0, end: 0 },
    expectedRevisionDelta: 1
  }))
})

test('rejects dropped revisions and incorrect selection endpoints', () => {
  assert.throws(() => assertSourceActionResult({
    baseRevision: 9,
    finalRevision: 9,
    baseSelectionStartOffset: 14,
    baseSelectionEndOffset: 14,
    finalSelectionStartOffset: 14,
    finalSelectionEndOffset: 15
  }, {
    expectedSelectionDelta: { start: 0, end: 2 },
    expectedRevisionDelta: 1
  }), /expected \[14, 16\]/u)

  assert.throws(() => assertSourceActionResult({
    baseRevision: 9,
    finalRevision: 9,
    baseSelectionStartOffset: 14,
    baseSelectionEndOffset: 14,
    finalSelectionStartOffset: 14,
    finalSelectionEndOffset: 16
  }, {
    expectedSelectionDelta: { start: 0, end: 2 },
    expectedRevisionDelta: 1
  }), /expected delta 1/u)
})

test('rejects settling on or publishing a stale preview artifact', () => {
  const result = {
    baseRevision: 9,
    finalRevision: 10,
    baseSelectionStartOffset: 14,
    baseSelectionEndOffset: 14,
    finalSelectionStartOffset: 15,
    finalSelectionEndOffset: 15,
    finalObservedPreviewSourceRevision: 9,
    lateStalePreviewStateEvents: 0
  }
  const expectations = {
    expectedCaretDelta: 1,
    expectedRevisionDelta: 1
  }

  assert.throws(
    () => assertSourceActionResult(result, expectations),
    /preview revision 9/u
  )
  assert.throws(
    () => assertSourceActionResult({
      ...result,
      finalObservedPreviewSourceRevision: 10,
      lateStalePreviewStateEvents: 1
    }, expectations),
    /published 1 stale preview/u
  )
})
