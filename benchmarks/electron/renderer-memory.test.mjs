import assert from 'node:assert/strict'
import { test } from 'node:test'

import { sampleRendererHeapAfterGc } from './renderer-memory.mjs'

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
