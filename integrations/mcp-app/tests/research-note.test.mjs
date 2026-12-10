import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialNote, manualNote, updatedNote, proposeNote, allowedNotes } from '../experimental/research-note.mjs'

test('synthetic host revision preserves the manually edited citation and formula note', () => {
  assert.equal(proposeNote(initialNote), null)
  assert.equal(proposeNote('arbitrary source'), null)
  for (const source of [manualNote, updatedNote]) {
    const proposed = proposeNote(source)
    assert.ok(proposed.startsWith(source))
    assert.ok(proposed.includes('$d = v t$'))
    assert.ok(proposed.includes('https://example.org/research-note'))
    assert.ok(allowedNotes.includes(proposed))
  }
})
