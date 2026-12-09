import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sourceEditRange } from '../experimental/source-edit-range.mjs'

test('plain source edit range preserves unchanged prefix and suffix', () => {
  for (const [before, after, expected] of [
    ['abc', 'aXbc', { start: 1, end: 1, text: 'X' }],
    ['abc', 'ac', { start: 1, end: 2, text: '' }],
    ['abc', 'aXc', { start: 1, end: 2, text: 'X' }],
    ['😀abc', '😀Xbc', { start: 2, end: 3, text: 'X' }],
    ['a\nb', 'a\nX\nb', { start: 2, end: 2, text: 'X\n' }],
    ['', 'abc', { start: 0, end: 0, text: 'abc' }],
    ['abc', '', { start: 0, end: 3, text: '' }],
    ['abc', 'abc', null]
  ]) {
    assert.deepEqual(sourceEditRange(before, after), expected)
    if (expected) assert.equal(before.slice(0, expected.start) + expected.text + before.slice(expected.end), after)
  }
})
