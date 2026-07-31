import assert from 'node:assert/strict'
import test from 'node:test'

import {
  assertConsecutiveParagraphTransitions,
  assertImeTransition
} from './text-input-scenarios.mjs'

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

test('accepts two rendered paragraph slots, deletion, restoration, and exact undo', () => {
  assert.doesNotThrow(() => assertConsecutiveParagraphTransitions({
    first: editSample(8, 10, 1, 2),
    second: editSample(10, 12, 1, 2),
    deletion: editSample(12, 10),
    restoreDeletion: editSample(10, 12),
    undoSecond: editSample(12, 10),
    undoFirst: editSample(10, 8),
    persistedSources: [
      'Before\n\n\n\nAfter',
      'Before\n\nAfter',
      'Before\n\n\n\nAfter',
      'BeforeAfter'
    ],
    expectedSources: {
      inserted: 'Before\n\n\n\nAfter',
      deleted: 'Before\n\nAfter',
      restored: 'Before\n\n\n\nAfter',
      original: 'BeforeAfter'
    }
  }))
})

test('rejects a blank paragraph slot without rendered feedback or canonical cleanup', () => {
  assert.throws(() => assertConsecutiveParagraphTransitions({
    first: editSample(8, 10, 0, 2),
    second: editSample(10, 12, 1, 2),
    deletion: editSample(12, 10),
    restoreDeletion: editSample(10, 12),
    undoSecond: editSample(12, 10),
    undoFirst: editSample(10, 8),
    persistedSources: [
      'Before\n\u00A0\n\n\nAfter',
      'Before\n\nAfter',
      'Before\n\n\n\nAfter',
      'BeforeAfter'
    ],
    expectedSources: {
      inserted: 'Before\n\n\n\nAfter',
      deleted: 'Before\n\nAfter',
      restored: 'Before\n\n\n\nAfter',
      original: 'BeforeAfter'
    }
  }), /rendered caret feedback|placeholder anchor/u)
})

test('rejects paragraph Enter without its safe pending and validated final revisions', () => {
  assert.throws(() => assertConsecutiveParagraphTransitions({
    first: editSample(8, 10),
    second: editSample(10, 12, 1, 2),
    deletion: editSample(12, 10),
    restoreDeletion: editSample(10, 12),
    undoSecond: editSample(12, 10),
    undoFirst: editSample(10, 8),
    persistedSources: [
      'Before\n\n\n\nAfter',
      'Before\n\nAfter',
      'Before\n\n\n\nAfter',
      'BeforeAfter'
    ],
    expectedSources: {
      inserted: 'Before\n\n\n\nAfter',
      deleted: 'Before\n\nAfter',
      restored: 'Before\n\n\n\nAfter',
      original: 'BeforeAfter'
    }
  }), /two canonical revisions/u)
})

function editSample(
  baseSelectionStartOffset,
  finalSelectionStartOffset,
  positions = 1,
  revisionDelta = 1
) {
  return {
    baseRevision: 10,
    finalRevision: 10 + revisionDelta,
    observedSourceRevisions: revisionDelta,
    baseSelectionStartOffset,
    baseSelectionEndOffset: baseSelectionStartOffset,
    finalSelectionStartOffset,
    finalSelectionEndOffset: finalSelectionStartOffset,
    renderedPositionCount: positions
  }
}
