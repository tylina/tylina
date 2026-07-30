import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createPointerDragLatency,
  restorePointerDragSelection
} from './editor-interactions.mjs'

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

test('waits for restored provider-backed caret feedback before the next action', async () => {
  let feedbackPolls = 0
  const client = {
    async send(method, params = {}) {
      if (method !== 'Runtime.evaluate') return {}
      const expression = params.expression ?? ''
      const value = expression.includes('detail.selectedRenderedPositions.length > 0')
        ? ++feedbackPolls > 1
        : expression.includes(
            "events.at(-1)?.detail?.selectedSourceRange?.start.offset"
          )
          ? 10
          : true
      return { result: { value } }
    }
  }

  await restorePointerDragSelection(client, {
    baseCaretOffset: 10,
    selectedStartOffset: 10,
    selectedEndOffset: 20
  })

  assert.equal(feedbackPolls, 2)
})
