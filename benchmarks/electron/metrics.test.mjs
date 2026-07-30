import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  assertPointerDragWorkIsBounded,
  assertTextInputWorkIsBounded,
  assertVisualLineNavigationUsed,
  createActionSidecarMetrics,
  createPointerDragMetrics,
  createRequestCountMetrics,
  drainSidecarPerformanceSamples,
  summarizePointerDragSidecarSamples
} from './metrics.mjs'

test('summarizes bounded pointer-drag sidecar work', () => {
  const samples = [
    performanceSample('resolveSourceRangeForHit', 1, 9),
    performanceSample('resolveSourceRangeForHit', 1, 5),
    performanceSample('inspectDocumentContext', 5, 7)
  ]

  assert.deepEqual(summarizePointerDragSidecarSamples(samples), {
    sidecarSamples: samples,
    requestCounts: {
      resolveSourceRangeForHit: 2,
      inspectDocumentContext: 1
    },
    hitRequestCount: 2,
    hitRequestSpanMs: 8,
    peakPendingHitRequests: 2
  })
})

test('reports per-action request counts without hiding absent query kinds', () => {
  const metrics = createRequestCountMetrics([
    {
      requestCounts: {
        resolveSourceRangeForHit: 3,
        inspectDocumentContext: 1
      }
    },
    {
      requestCounts: {
        resolveSourceRangeForHit: 4
      }
    }
  ], 'pointerDragRequests')

  assert.equal(metrics['pointerDragRequests:resolveSourceRangeForHit'].p50, 3.5)
  assert.equal(metrics['pointerDragRequests:inspectDocumentContext'].min, 0)
})

test('reports sidecar duration and count per measured action', () => {
  const metrics = createActionSidecarMetrics('pasteSidecar', [
    {
      sidecarSamples: [
        performanceSample('prepareContentPaste', 1, 4),
        performanceSample('compileToIncrementalSvgFrame', 4, 9)
      ]
    },
    {
      sidecarSamples: [
        performanceSample('compileToIncrementalSvgFrame', 10, 12)
      ]
    }
  ])

  assert.equal(
    metrics['pasteSidecarTotal:compileToIncrementalSvgFrame'].p50,
    3.5
  )
  assert.equal(metrics['pasteSidecarTotal:prepareContentPaste'].min, 0)
  assert.equal(metrics['pasteSidecarSamples:prepareContentPaste'].p50, 0.5)
})

test('accepts bounded live feedback and one settled semantic inspection', () => {
  assert.doesNotThrow(() => assertPointerDragWorkIsBounded([{
    dispatchedMoves: 6,
    requestCounts: {
      resolveSourceRangeForHit: 7,
      sourceRangeToRenderedSelectionBoxes: 4,
      inspectTable: 1
    }
  }]))
})

test('rejects repeated hits and repeated semantic inspection during pointer drag', () => {
  assert.throws(
    () => assertPointerDragWorkIsBounded([{
      dispatchedMoves: 1,
      requestCounts: {
        resolveSourceRangeForHit: 3
      }
    }]),
    /expected at most 2/u
  )
  assert.throws(
    () => assertPointerDragWorkIsBounded([{
      dispatchedMoves: 6,
      requestCounts: {
        resolveSourceRangeForHit: 7,
        inspectTable: 2
      }
    }]),
    /inspectTable requests; settled semantic inspection must run at most once/u
  )
})

test('requires bounded exact paste and IME work', () => {
  const paste = {
    requestCounts: {
      prepareContentPaste: 1,
      prepareMarkdownPaste: 1,
      compileToIncrementalSvgFrame: 1
    }
  }
  const ime = {
    requestCounts: {
      compileToIncrementalSvgFrame: 2
    }
  }
  assert.doesNotThrow(() => assertTextInputWorkIsBounded({
    pasteSamples: [paste],
    imeSamples: [ime]
  }))
  assert.throws(() => assertTextInputWorkIsBounded({
    pasteSamples: [{
      requestCounts: {
        prepareContentPaste: 1,
        prepareMarkdownPaste: 2,
        compileToIncrementalSvgFrame: 1
      }
    }],
    imeSamples: [ime]
  }), /prepareMarkdownPaste requests; expected exactly 1/u)
  assert.throws(() => assertTextInputWorkIsBounded({
    pasteSamples: [paste],
    imeSamples: [{
      requestCounts: {
        compileToIncrementalSvgFrame: 3
      }
    }]
  }), /expected exactly 2/u)
})

test('names an independently sampled pointer scenario without mixing its metrics', () => {
  const metrics = createPointerDragMetrics('pointerDragSingleMove', [{
    rangeMs: 5,
    settledRangeMs: 7,
    boxesMs: 8,
    pointerDispatchMs: 2,
    firstRangeAfterMoveMs: 3,
    settledRangeAfterLastMoveMs: 4,
    boxesAfterLastMoveMs: 5,
    firstStateCommitAfterDispatchMs: 2,
    settledStateCommitAfterDispatchMs: 3,
    boxesAfterSettledRangeMs: 1,
    interactionPhases: {
      'drag-anchor-query': 1,
      'drag-focus-query': 2,
      'drag-selection-dispatch': 0.1
    },
    interactionPhaseCounts: {
      'drag-anchor-query': 1,
      'drag-focus-query': 1,
      'drag-selection-dispatch': 1
    },
    hitRequestSpanMs: 2,
    hitRequestCount: 2,
    peakPendingHitRequests: 2,
    dispatchedMoves: 1,
    sourceSpan: 4,
    boxCount: 1,
    pointerDownHandlerMs: 1,
    firstMoveHandlerMs: 1,
    pointerUpHandlerMs: 1,
    pointerDownToFirstMoveGapMs: 1,
    lastMoveToPointerUpGapMs: 1,
    requestCounts: { resolveSourceRangeForHit: 2 }
  }])

  assert.equal(metrics.pointerDragSingleMoveDispatch.p50, 2)
  assert.equal(metrics.pointerDragSingleMoveFirstStateCommitAfterDispatch.p50, 2)
  assert.equal(
    metrics['pointerDragSingleMoveInteractionTotal:drag-focus-query'].p50,
    2
  )
  assert.equal(
    metrics['pointerDragSingleMoveInteractionSamples:drag-focus-query'].p50,
    1
  )
  assert.equal(
    metrics['pointerDragSingleMoveRequests:resolveSourceRangeForHit'].p50,
    2
  )
})

test('drains structured sidecar samples from an Electron child log', () => {
  let cleared = false
  const child = {
    readLog: () =>
      'noise\nTYLINA_SIDECAR_PERFORMANCE ' +
      JSON.stringify(performanceSample('resolveSourceRangeForHit', 1, 2)),
    clearLog: () => {
      cleared = true
    }
  }

  assert.equal(drainSidecarPerformanceSamples(child)[0].durationMs, 1)
  assert.equal(cleared, true)
})

test('requires Slides arrows to reach the real visual-line sidecar query', () => {
  assert.doesNotThrow(() => assertVisualLineNavigationUsed([
    performanceSample('documentTargetForVisualNavigation', 1, 2)
  ]))
  assert.throws(
    () => assertVisualLineNavigationUsed([
      {
        ...performanceSample('documentTargetForVisualNavigation', 1, 2),
        succeeded: false
      }
    ]),
    /without a successful visual-line sidecar query; observed=1/
  )
  assert.throws(
    () => assertVisualLineNavigationUsed([]),
    /without a successful visual-line sidecar query; observed=0/
  )
})

function performanceSample(queryKind, startedAtMs, completedAtMs) {
  return {
    queryKind,
    sourceRevision: 1,
    startedAtMs,
    completedAtMs,
    durationMs: completedAtMs - startedAtMs,
    succeeded: true
  }
}
