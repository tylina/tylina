import assert from 'node:assert/strict'
import test from 'node:test'

import {
  canReachFixtureMarkerWithArrows,
  firstSelectableFixtureMarkerOffset,
  focusCurrentDocumentEditTarget,
  fixtureMarkerProbeOffsets,
  selectionCollapseDirection
} from './edit-target.mjs'

test('uses a nearby observed caret before its page coordinate can become stale', () => {
  assert.equal(
    canReachFixtureMarkerWithArrows({ start: 191, end: 191 }, 193, 19),
    true
  )
  assert.equal(
    canReachFixtureMarkerWithArrows({ start: 100, end: 100 }, 193, 19),
    false
  )
  assert.equal(
    canReachFixtureMarkerWithArrows({ start: 180, end: 220 }, 193, 19),
    true
  )
})

test('places the selection probe after the first marker character', () => {
  assert.equal(firstSelectableFixtureMarkerOffset(218, 20), 219)
})

test('rejects an empty fixture marker because Shift+Left could only select outside it', () => {
  assert.throws(
    () => firstSelectableFixtureMarkerOffset(218, 0),
    /must contain at least one UTF-16 code unit/
  )
})

test('queries provider-backed positions within the explicit fixture marker', () => {
  assert.deepEqual(fixtureMarkerProbeOffsets(218, 20), [219, 218, 237])
  assert.deepEqual(fixtureMarkerProbeOffsets(218, 1), [219, 218])
})

test('collapses a containing selection toward its nearest marker edge', () => {
  assert.equal(
    selectionCollapseDirection({ start: 128, end: 262 }, 227),
    'ArrowRight'
  )
  assert.equal(
    selectionCollapseDirection({ start: 128, end: 262 }, 160),
    'ArrowLeft'
  )
})

test('refocuses the existing Document input without remapping the caret', async () => {
  const expressions = []
  const client = {
    async send(method, request) {
      assert.equal(method, 'Runtime.evaluate')
      expressions.push(request.expression)
      return { result: { value: true } }
    }
  }

  await focusCurrentDocumentEditTarget(client)

  assert.equal(expressions.length, 1)
  assert.match(expressions[0], /document-input-bridge/u)
  assert.match(expressions[0], /bridge\.focus\(\)/u)
})
