import assert from 'node:assert/strict'
import test from 'node:test'

import { createPointerDragLatency } from './editor-interactions.mjs'

test('separates pointer dispatch time from application response latency', () => {
  assert.deepEqual(createPointerDragLatency({
    pointerEvents: [
      { type: 'pointerdown', phase: 'start', t: 100 },
      { type: 'pointerdown', phase: 'end', t: 101 },
      { type: 'pointermove', phase: 'start', t: 104 },
      { type: 'pointermove', phase: 'end', t: 106 },
      { type: 'pointermove', phase: 'start', t: 112 },
      { type: 'pointermove', phase: 'end', t: 113 },
      { type: 'pointerup', phase: 'start', t: 116 },
      { type: 'pointerup', phase: 'end', t: 117 }
    ],
    firstRangeAt: 109,
    settledRangeAt: 120,
    boxesAt: 123
  }), {
    pointerDispatchMs: 16,
    pointerDownHandlerMs: 1,
    firstMoveHandlerMs: 2,
    pointerUpHandlerMs: 1,
    pointerDownToFirstMoveGapMs: 3,
    lastMoveToPointerUpGapMs: 3,
    firstRangeAfterMoveMs: 5,
    settledRangeAfterLastMoveMs: 7,
    boxesAfterLastMoveMs: 10
  })
})

test('rejects an incomplete pointer gesture', () => {
  assert.throws(
    () => createPointerDragLatency({
      pointerEvents: [{ type: 'pointerdown', phase: 'start', t: 100 }],
      firstRangeAt: 109,
      settledRangeAt: 120,
      boxesAt: 123
    }),
    /complete pointer gesture/
  )
})
