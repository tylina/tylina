import assert from 'node:assert/strict'
import test from 'node:test'

import {
  firstSelectableFixtureMarkerOffset,
  fixtureMarkerProbeOffsets
} from './edit-target.mjs'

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
