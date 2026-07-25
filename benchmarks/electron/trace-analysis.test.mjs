import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createPointerTraceMetrics,
  createSourceTraceMetrics
} from './trace-analysis.mjs'

test('attributes renderer work to marked pointer trace segments', () => {
  const events = [
    pointerMark('tylina:pointer:burst:1:action:start', 100),
    pointerMark('tylina:pointer:burst:1:1:pointerdown:start', 110),
    pointerMark('tylina:pointer:burst:1:1:pointerdown:end', 120),
    completeEvent('UpdateLayoutTree', 125, 20),
    completeEvent('Layout', 130, 5),
    pointerMark('tylina:pointer:burst:1:2:pointermove:start', 150),
    pointerMark('tylina:pointer:burst:1:2:pointermove:end', 160),
    completeEvent('Paint', 170, 20),
    pointerMark('tylina:pointer:burst:1:3:pointerup:start', 200),
    pointerMark('tylina:pointer:burst:1:3:pointerup:end', 205),
    pointerMark('tylina:pointer:burst:1:action:settled', 220)
  ]

  const metrics = createPointerTraceMetrics(events)

  assert.equal(metrics['tracePointerBurstPointerDownToFirstMove:window'].p50, 0.03)
  assert.equal(
    metrics['tracePointerBurstPointerDownToFirstMove:UpdateLayoutTree'].p50,
    0.02
  )
  assert.equal(
    metrics['tracePointerBurstPointerDownToFirstMove:Layout'].p50,
    0.005
  )
  assert.equal(metrics['tracePointerBurstLastMoveToPointerUp:window'].p50, 0.04)
  assert.equal(
    metrics['tracePointerBurstLastMoveToPointerUp:Paint'].p50,
    0.02
  )
})

test('includes paced pointer gestures in trace attribution', () => {
  const metrics = createPointerTraceMetrics([
    pointerMark('tylina:pointer:paced:1:action:start', 100),
    pointerMark('tylina:pointer:paced:1:1:pointerdown:start', 105),
    pointerMark('tylina:pointer:paced:1:1:pointerdown:end', 110),
    pointerMark('tylina:pointer:paced:1:2:pointermove:start', 120),
    pointerMark('tylina:pointer:paced:1:2:pointermove:end', 130),
    completeEvent('Layout', 132, 6),
    pointerMark('tylina:pointer:paced:1:3:pointerup:start', 140),
    pointerMark('tylina:pointer:paced:1:3:pointerup:end', 145),
    pointerMark('tylina:pointer:paced:1:action:settled', 150)
  ])

  assert.equal(metrics['tracePointerPacedAction:window'].p50, 0.05)
  assert.equal(metrics['tracePointerPacedLastMoveToPointerUp:Layout'].p50, 0.006)
})

test('attributes input work between canonical, preview, and feedback stages', () => {
  const metrics = createSourceTraceMetrics([
    sourceMark('tylina:source:burst-backspace:3:action:start', 100),
    completeEvent('EventDispatch', 102, 5),
    sourceMark('tylina:source:burst-backspace:3:stage:first-canonical', 110),
    completeEvent('FunctionCall', 112, 8),
    sourceMark('tylina:source:burst-backspace:3:stage:final-canonical', 125),
    completeEvent('Layout', 128, 12),
    sourceMark('tylina:source:burst-backspace:3:stage:preview', 145),
    completeEvent('Paint', 147, 4),
    sourceMark('tylina:source:burst-backspace:3:stage:feedback', 155),
    sourceMark('tylina:source:burst-backspace:3:action:settled', 160)
  ])

  assert.equal(
    metrics['traceSourceBurstBackspaceDispatchToFirstCanonical:EventDispatch'].p50,
    0.005
  )
  assert.equal(
    metrics['traceSourceBurstBackspaceFirstToFinalCanonical:FunctionCall'].p50,
    0.008
  )
  assert.equal(
    metrics['traceSourceBurstBackspaceFinalCanonicalToPreview:Layout'].p50,
    0.012
  )
  assert.equal(
    metrics['traceSourceBurstBackspacePreviewToFeedback:Paint'].p50,
    0.004
  )
})

test('attributes new source scenarios without a trace-parser allowlist', () => {
  const metrics = createSourceTraceMetrics([
    sourceMark('tylina:source:ime-preedit:4:action:start', 100),
    completeEvent('EventDispatch', 102, 4),
    sourceMark('tylina:source:ime-preedit:4:stage:preview', 112),
    sourceMark('tylina:source:ime-preedit:4:stage:feedback', 114),
    sourceMark('tylina:source:ime-preedit:4:action:settled', 116)
  ])

  assert.equal(
    metrics['traceSourceImePreeditAction:EventDispatch'].p50,
    0.004
  )
  assert.equal(
    metrics['traceSourceImePreeditPreviewToFeedback:window'].p50,
    0.002
  )
})

function pointerMark(name, ts) {
  return {
    cat: 'blink.user_timing',
    name,
    ph: 'I',
    pid: 1,
    tid: 2,
    ts
  }
}

function sourceMark(name, ts) {
  return pointerMark(name, ts)
}

function completeEvent(name, ts, dur) {
  return {
    cat: 'devtools.timeline',
    name,
    ph: 'X',
    pid: 1,
    tid: 2,
    ts,
    dur
  }
}
