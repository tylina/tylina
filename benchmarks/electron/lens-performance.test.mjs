import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createLensPerformanceResult,
  formatLensPerformanceSummary
} from './lens-performance.mjs'

test('reports the real Source Lens lifecycle and its correctness invariants', () => {
  const measurement = {
    samples: Array.from({ length: 5 }, (_, index) =>
      createLifecycleSample(10 + index)
    )
  }
  const result = createLensPerformanceResult({
    fixture: {
      id: 'small',
      name: 'Small document',
      mappingKind: 'text',
      sourceBytes: 100,
      sourceSha256: 'fixture-source'
    },
    browserVersion: { product: 'Chrome/1' },
    dimensions: { pages: 1, domElements: 100 },
    measurement,
    environment: {
      repoRootPath: process.cwd(),
      electronMode: 'preview',
      profile: 'release',
      sampleCount: 5
    }
  })

  assert.equal(
    result.variant,
    'electron-preview-release-sidecar-source-lens-lifecycle'
  )
  assert.equal(result.metrics.lensOpen.p50, 12)
  assert.equal(result.metrics.lensDraftPreview.p50, 32)
  assert.equal(result.metrics.lensCancelCanonicalRevisionDelta.max, 0)
  assert.equal(result.metrics.lensCommitCanonicalRevisionDelta.min, 1)
  assert.equal(result.metrics.lensUndoCaretDelta.min, -3)
  assert.equal(result.metrics.lensOpenCompileRequests.max, 0)
  assert.equal(result.metrics.lensDraftCompileRequests.min, 1)
  assert.equal(result.metrics.lensUndoCompileRequests.max, 1)
  assert.equal(result.metrics.lensLateStalePreviewStateEvents.max, 0)

  const lines = formatLensPerformanceSummary(result)
  assert.ok(lines.some((line) => line.startsWith('open:')))
  assert.ok(lines.some((line) => line.startsWith('commit:')))
  assert.ok(lines.some((line) => line.includes('cancelRevisionDelta=0')))
  assert.ok(lines.some((line) => line.includes('undoCaretDelta=-3')))
})

test('rejects a Lens sample that changes canonical source during draft preview', () => {
  const measurement = {
    samples: [
      {
        ...createLifecycleSample(10),
        cancelDraft: {
          ...createLifecycleSample(10).cancelDraft,
          finalRevision: 4
        }
      }
    ]
  }

  assert.throws(
    () => createLensPerformanceResult({
      fixture: {
        id: 'small',
        name: 'Small document',
        mappingKind: 'text',
        sourceBytes: 100,
        sourceSha256: 'fixture-source'
      },
      browserVersion: { product: 'Chrome/1' },
      dimensions: { pages: 1, domElements: 100 },
      measurement,
      environment: {
        repoRootPath: process.cwd(),
        electronMode: 'preview',
        profile: 'release',
        sampleCount: 1
      }
    }),
    /draft preview advanced canonical revision/u
  )
})

test('reports Typst-native math Lens deltas separately from code Lens', () => {
  const measurement = {
    kind: 'math',
    committedLength: 14,
    samples: Array.from({ length: 5 }, (_, index) =>
      createLifecycleSample(10 + index, 14)
    )
  }
  const result = createLensPerformanceResult({
    fixture: {
      id: 'small',
      name: 'Small document',
      mappingKind: 'text',
      sourceBytes: 100,
      sourceSha256: 'fixture-source'
    },
    browserVersion: { product: 'Chrome/1' },
    dimensions: { pages: 1, domElements: 100 },
    measurement,
    environment: {
      repoRootPath: process.cwd(),
      electronMode: 'preview',
      profile: 'release',
      sampleCount: 5
    }
  })

  assert.equal(
    result.variant,
    'electron-preview-release-sidecar-source-lens-math-lifecycle'
  )
  assert.equal(result.lensKind, 'math')
  assert.equal(result.metrics.lensCommitCaretDelta.min, 14)
  assert.equal(result.metrics.lensUndoCaretDelta.min, -14)
  assert.ok(formatLensPerformanceSummary(result).some((line) =>
    line.includes('Typst math Lens lifecycle')))
})

function createLifecycleSample(durationMs, committedLength = 3) {
  const open = {
    durationMs,
    baseRevision: 2,
    finalRevision: 2,
    baseSelectionStartOffset: 12,
    baseSelectionEndOffset: 12,
    finalSelectionStartOffset: 12,
    finalSelectionEndOffset: 12,
    measured: true,
    ownedFocus: true,
    enqueuedCompileRequests: 0
  }
  const draft = {
    baseRevision: 2,
    finalRevision: 2,
    previewMs: durationMs + 20,
    lateStalePreviewStateEvents: 0,
    enqueuedCompileRequests: 1
  }
  const cancel = {
    baseRevision: 2,
    finalRevision: 2,
    baseSelectionStartOffset: 12,
    baseSelectionEndOffset: 12,
    finalSelectionStartOffset: 12,
    finalSelectionEndOffset: 12,
    closeMs: durationMs + 1,
    focusReturnMs: durationMs + 2,
    previewMs: durationMs + 30,
    lateStalePreviewStateEvents: 0,
    enqueuedCompileRequests: 1
  }
  const commit = {
    baseRevision: 2,
    finalRevision: 3,
    baseSelectionStartOffset: 12,
    finalSelectionStartOffset: 12 + committedLength,
    finalSelectionEndOffset: 12 + committedLength,
    finalCanonicalAcceptMs: durationMs + 3,
    previewMs: durationMs + 40,
    closeMs: durationMs + 1,
    focusReturnMs: durationMs + 2,
    lateStalePreviewStateEvents: 0,
    enqueuedCompileRequests: 1
  }
  const undo = {
    baseRevision: 3,
    finalRevision: 4,
    baseSelectionStartOffset: 12 + committedLength,
    finalSelectionStartOffset: 12,
    finalSelectionEndOffset: 12,
    finalCanonicalAcceptMs: durationMs + 4,
    previewMs: durationMs + 50,
    lateStalePreviewStateEvents: 0,
    enqueuedCompileRequests: 1
  }
  const resize = {
    verifiedEdges: ['east', 'west', 'south', 'north'],
    state: {
      revision: open.finalRevision,
      selectionStart: open.finalSelectionStartOffset,
      selectionEnd: open.finalSelectionEndOffset,
      ownedFocus: true
    }
  }
  return {
    cancelOpen: { ...open },
    resize,
    cancelDraft: { ...draft },
    cancel,
    commitOpen: { ...open },
    commitDraft: { ...draft },
    commit,
    undo
  }
}
