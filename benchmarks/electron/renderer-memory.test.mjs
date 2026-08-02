import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  assertRendererMemoryCyclesBounded,
  sampleRendererHeapAfterGc
} from './renderer-memory.mjs'

test('collects renderer garbage before reading live heap usage', async () => {
  const calls = []
  const client = {
    async send(method) {
      calls.push(method)
      if (method === 'Runtime.getHeapUsage') {
        return {
          usedSize: 11,
          totalSize: 22,
          embedderHeapUsedSize: 33,
          backingStorageSize: 44
        }
      }
      if (method === 'Memory.getDOMCounters') {
        return { documents: 2, nodes: 55, jsEventListeners: 8 }
      }
      return {}
    }
  }

  assert.deepEqual(await sampleRendererHeapAfterGc(client), {
    usedSize: 11,
    totalSize: 22,
    embedderHeapUsedSize: 33,
    backingStorageSize: 44,
    documents: 2,
    nodes: 55,
    jsEventListeners: 8
  })
  assert.deepEqual(calls, [
    'HeapProfiler.enable',
    'HeapProfiler.collectGarbage',
    'Runtime.getHeapUsage',
    'Memory.getDOMCounters'
  ])
})

test('accepts bounded renderer state after repeated Slides cycles', () => {
  assertRendererMemoryCyclesBounded({
    slidesAfterExit: memorySample(),
    slidesAfterExitCycle2: memorySample({ usedSize: 1_500_000, nodes: 1_030 }),
    slidesAfterExitCycle3: memorySample({ jsEventListeners: 112 })
  })
})

test('rejects monotonic renderer listener retention after Slides exits', () => {
  assert.throws(
    () => assertRendererMemoryCyclesBounded({
      slidesAfterExit: memorySample(),
      slidesAfterExitCycle2: memorySample(),
      slidesAfterExitCycle3: memorySample({ jsEventListeners: 117 })
    }),
    /jsEventListeners/u
  )
})

function memorySample(overrides = {}) {
  return {
    usedSize: 1_000_000,
    totalSize: 2_000_000,
    embedderHeapUsedSize: 750_000,
    backingStorageSize: 500_000,
    documents: 2,
    nodes: 1_000,
    jsEventListeners: 100,
    ...overrides
  }
}
