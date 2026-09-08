import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createInteractionObservationMetrics } from './fixture-result.mjs'

test('summarizes every structural copy and the custom table interaction', () => {
  const metrics = createInteractionObservationMetrics({
    initialDocumentPoint: {
      feedbackMs: 12.5
    },
    documentCopy: [
      copyInteraction({ exactBytes: 22, completeBytes: 430 }),
      copyInteraction({ exactBytes: 52, completeBytes: 63 })
    ],
    customTable: {
      sourceRevisionDelta: 1,
      undoRevisionDelta: 1,
      sourcePreserved: true,
      rowColumnControlsEnabled: true,
      structuralEditsVerified: [
        'insert-row',
        'insert-column',
        'merge',
        'split'
      ],
      standardPresetConversionAvailable: true
    }
  })

  assert.equal(metrics.initialDocumentPointFeedback.p50, 12.5)
  assert.equal(metrics.documentCopyInteractions.p50, 2)
  assert.equal(metrics.documentCopyExactBytes.min, 22)
  assert.equal(metrics.documentCopyExactBytes.max, 52)
  assert.equal(metrics.documentCopyCompleteBytes.min, 63)
  assert.equal(metrics.documentCopyCompleteBytes.max, 430)
  assert.equal(metrics.documentCopySourceRevisionDelta.max, 0)
  assert.equal(metrics.documentCopyClipboardChoicesVerified.min, 4)
  assert.equal(metrics.documentCopyReverseSelectionVerified.min, 1)
  assert.equal(metrics.documentCopyFocusReturned.min, 1)
  assert.equal(metrics.customTableSourceRevisionDelta.p50, 1)
  assert.equal(metrics.customTableUndoRevisionDelta.p50, 1)
  assert.equal(metrics.customTableSourcePreserved.p50, 1)
  assert.equal(metrics.customTableRowColumnControlsEnabled.p50, 1)
  assert.equal(metrics.customTableStructuralEditsVerified.p50, 4)
  assert.equal(metrics.customTableStandardPresetConversionAvailable.p50, 1)
})

function copyInteraction(overrides) {
  return {
    exactBytes: 10,
    completeBytes: 20,
    sourceRevisionDelta: 0,
    clipboardChoicesVerified: 4,
    reverseSelectionVerified: true,
    returnedFocus: 'document-input-bridge',
    ...overrides
  }
}
