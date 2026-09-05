// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import { DocumentPreambleInputModel } from '../../../../../../packages/editor/src/document/preamble-area/input-model'

afterEach(() => { for (const model of monaco.editor.getModels()) model.dispose() })

test('keeps transferred input in the real local model before mounting, with Unicode, CRLF and local Undo', async () => {
  const changed = vi.fn()
  const draft = new DocumentPreambleInputModel('\r\nBody.', 2, { start: 0, end: 0 }, changed)
  expect(draft.insertText('中文')).toBe(true)
  expect(draft.insertText(' 😀')).toBe(true)
  expect(draft.model.getValue()).toBe('中文 😀\r\nBody.')
  expect(draft.readEnd()).toBe(7)
  expect(changed).toHaveBeenLastCalledWith('中文 😀\r\nBody.', 7, { start: 5, end: 5 })
  await draft.model.undo()
  expect(draft.model.getValue()).toBe('\r\nBody.')
  await draft.model.redo()
  expect(draft.model.getValue()).toBe('中文 😀\r\nBody.')
})

test('hands later input to the mounted editor and refuses edits after the owning session closes', () => {
  const draft = new DocumentPreambleInputModel('Prefix\nBody.', 7, { start: 0, end: 6 }, vi.fn())
  draft.insertText('First')
  expect(draft.model.getValue()).toBe('First\nBody.')
  const input = vi.fn()
  const release = draft.bindInput(input)
  draft.insertText('Second')
  expect(input).toHaveBeenCalledExactlyOnceWith('Second')
  release()
  draft.dispose()
  expect(draft.insertText('Late')).toBe(false)
})
