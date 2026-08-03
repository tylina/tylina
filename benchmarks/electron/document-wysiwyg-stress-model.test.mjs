import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createDocumentStressFailure,
  createDocumentStressTrace,
  normalizeDocumentStressPrefixLength,
  normalizeDocumentStressSeed
} from './document-wysiwyg-stress-model.mjs'

test('builds a deterministic mixed trace with every required operation', () => {
  const first = createDocumentStressTrace(17)
  const second = createDocumentStressTrace(17)
  assert.deepEqual(first, second)
  assert.notDeepEqual(first, createDocumentStressTrace(18))

  const ids = new Set(first.map(({ id }) => id))
  for (const id of [
    'click',
    'double-click',
    'arrow-left',
    'arrow-right',
    'arrow-up',
    'arrow-down',
    'pointer-selection',
    'text-input',
    'backspace',
    'delete',
    'enter',
    'clipboard-copy',
    'clipboard-paste',
    'ime',
    'lens',
    'preamble'
  ]) {
    assert.equal(ids.has(id), true, `missing ${id}`)
  }

  const copyIndex = first.findIndex(({ id }) => id === 'clipboard-copy')
  assert.equal(first[copyIndex + 1]?.id, 'clipboard-paste')
  assert.deepEqual(
    first.map(({ index }) => index),
    first.map((_, index) => index)
  )
})

test('limits replay to a validated operation prefix', () => {
  const complete = createDocumentStressTrace(23)
  assert.deepEqual(
    createDocumentStressTrace(23, { prefixLength: 4 }),
    complete.slice(0, 4)
  )
  assert.equal(normalizeDocumentStressPrefixLength('', complete.length), null)
  assert.throws(
    () => normalizeDocumentStressPrefixLength(0, complete.length),
    /between 1/
  )
  assert.throws(
    () => normalizeDocumentStressPrefixLength(complete.length + 1, complete.length),
    /between 1/
  )
})

test('reports the first failure and the shortest already-proven prefix', () => {
  const trace = createDocumentStressTrace(31)
  const failure = createDocumentStressFailure({
    seed: 31,
    mode: 'split-right',
    trace,
    stepIndex: 2,
    error: new Error('feedback disappeared'),
    source: '= Current source',
    state: { sourceRevision: 7 },
    electronOutput: 'renderer log'
  })

  assert.equal(failure.firstFailure.stepIndex, 2)
  assert.equal(failure.firstFailure.message, 'feedback disappeared')
  assert.deepEqual(
    failure.shortestFailingPrefix,
    trace.slice(0, 3).map(({ index, id, kind, key, action }) => ({
      index,
      id,
      kind,
      ...(key ? { key } : {}),
      ...(action ? { action } : {})
    }))
  )
  assert.deepEqual(failure.replay, {
    seed: 31,
    prefixLength: 3,
    mode: 'split-right'
  })
  assert.equal(failure.source, '= Current source')
})

test('accepts decimal and hexadecimal seeds but rejects invalid values', () => {
  assert.equal(normalizeDocumentStressSeed('42'), 42)
  assert.equal(normalizeDocumentStressSeed('0x2a'), 42)
  assert.throws(() => normalizeDocumentStressSeed('-1'), /unsigned 32-bit/)
  assert.throws(() => normalizeDocumentStressSeed('nope'), /unsigned 32-bit/)
})
