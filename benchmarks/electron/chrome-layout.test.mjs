import assert from 'node:assert/strict'
import test from 'node:test'

import { assertDocumentChromeGeometry } from './chrome-layout.mjs'

const sidebar = rect(0, 280)
const source = rect(280, 480)
const handle = rect(480, 486)

test('accepts left Document chrome after an expanded sidebar and Split source pane', () => {
  assert.doesNotThrow(() => assertDocumentChromeGeometry({
    dock: 'left',
    document: rect(486, 1200),
    controls: rect(494, 630),
    sidebar,
    source,
    handle,
    requireSidebarAvoidance: true,
    requireSplitAvoidance: true
  }))
})

test('rejects controls positioned over the Split source pane', () => {
  assert.throws(
    () => assertDocumentChromeGeometry({
      dock: 'left',
      document: rect(280, 1200),
      controls: rect(288, 424),
      sidebar,
      source,
      handle,
      requireSidebarAvoidance: true,
      requireSplitAvoidance: true
    }),
    /Split source pane/
  )
})

test('accepts right controls aligned to the Document right edge', () => {
  assert.doesNotThrow(() => assertDocumentChromeGeometry({
    dock: 'right',
    document: rect(486, 1200),
    controls: rect(1056, 1192),
    sidebar,
    source,
    handle,
    requireSidebarAvoidance: true,
    requireSplitAvoidance: true
  }))
})

function rect(left, right) {
  return {
    left,
    right,
    top: 0,
    bottom: 800,
    width: right - left,
    height: 800
  }
}
