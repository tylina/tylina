// @vitest-environment happy-dom

import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { MonacoDocumentHistoryController } from '../../../../../../packages/editor/src/editor/source-repository/monaco-document-history'
import { setMonacoTextModelEolFromContents } from '../../../../../../packages/editor/src/editor/source-repository/monaco-text-model'
import { MonacoUndoAdapter } from '../../../../../../packages/editor/src/editor/source-repository/monaco-undo-adapter'
import { initializeTylinaMonacoServices } from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'

let fixtureId = 0

beforeAll(() => {
  initializeTylinaMonacoServices()
})

afterEach(() => {
  for (const model of monaco.editor.getModels()) {
    model.dispose()
  }
})

function createModel(contents = ''): monaco.editor.ITextModel {
  fixtureId += 1
  const model = monaco.editor.createModel(
    contents,
    'plaintext',
    monaco.Uri.parse(`file:///workspace/document-history-${fixtureId}.typ`)
  )
  setMonacoTextModelEolFromContents(model, contents)
  return model
}

function applyDocumentEdit({
  controller,
  model,
  start,
  end = start,
  text,
  operation,
  beforeSelection = { anchor: start, head: end }
}: {
  controller: MonacoDocumentHistoryController
  model: monaco.editor.ITextModel
  start: number
  end?: number
  text: string
  beforeSelection?: { anchor: number; head: number }
  operation:
    | { kind: 'typing'; text: string; group?: 'start' | 'continue' | 'finish' }
    | { kind: 'delete-left' }
    | { kind: 'delete-right' }
    | { kind: 'standalone' }
}): number {
  const boundary = controller.begin(model, operation, beforeSelection)
  const startPosition = model.getPositionAt(start)
  const endPosition = model.getPositionAt(end)
  model.pushEditOperations(
    null,
    [
      {
        range: new monaco.Range(
          startPosition.lineNumber,
          startPosition.column,
          endPosition.lineNumber,
          endPosition.column
        ),
        text
      }
    ],
    () => null
  )
  const nextOffset = start + text.length
  boundary.commit({ anchor: nextOffset, head: nextOffset })
  return nextOffset
}

describe('MonacoDocumentHistoryController', () => {
  test('matches Monaco native word and first-space typing groups', async () => {
    const controller = new MonacoDocumentHistoryController()
    const adapter = new MonacoUndoAdapter()
    const model = createModel()
    let offset = 0

    for (const character of 'abc def') {
      offset = applyDocumentEdit({
        controller,
        model,
        start: offset,
        text: character,
        operation: { kind: 'typing', text: character }
      })
    }

    expect(model.getValue()).toBe('abc def')
    await adapter.undo(model)
    expect(model.getValue()).toBe('abc')
    await adapter.undo(model)
    expect(model.getValue()).toBe('')
  })

  test('groups continuous delete-left edits and restores the whole segment once', async () => {
    const controller = new MonacoDocumentHistoryController()
    const adapter = new MonacoUndoAdapter()
    const model = createModel('test')
    let offset = 4

    for (let count = 0; count < 3; count += 1) {
      const beforeOffset = offset
      offset = applyDocumentEdit({
        controller,
        model,
        start: offset - 1,
        end: offset,
        text: '',
        operation: { kind: 'delete-left' },
        beforeSelection: { anchor: beforeOffset, head: beforeOffset }
      })
    }

    expect(model.getValue()).toBe('t')
    await adapter.undo(model)
    expect(model.getValue()).toBe('test')
  })

  test('closes the current group when selection continuity or model version changes', async () => {
    const controller = new MonacoDocumentHistoryController()
    const adapter = new MonacoUndoAdapter()
    const model = createModel()
    applyDocumentEdit({
      controller,
      model,
      start: 0,
      text: 'a',
      operation: { kind: 'typing', text: 'a' }
    })
    applyDocumentEdit({
      controller,
      model,
      start: 0,
      text: 'b',
      operation: { kind: 'typing', text: 'b' }
    })

    expect(model.getValue()).toBe('ba')
    await adapter.undo(model)
    expect(model.getValue()).toBe('a')
    await adapter.undo(model)
    expect(model.getValue()).toBe('')
  })

  test('isolates paste, Enter, completion, and tool-style standalone actions', async () => {
    const controller = new MonacoDocumentHistoryController()
    const adapter = new MonacoUndoAdapter()
    const model = createModel('a')
    applyDocumentEdit({
      controller,
      model,
      start: 1,
      text: '\nblock',
      operation: { kind: 'standalone' }
    })
    applyDocumentEdit({
      controller,
      model,
      start: model.getValueLength(),
      text: '!',
      operation: { kind: 'typing', text: '!' }
    })

    await adapter.undo(model)
    expect(model.getValue()).toBe('a\nblock')
    await adapter.undo(model)
    expect(model.getValue()).toBe('a')
  })

  test('keeps an asynchronous input refinement in one explicit history group', async () => {
    const controller = new MonacoDocumentHistoryController()
    const adapter = new MonacoUndoAdapter()
    const model = createModel('item')

    let offset = applyDocumentEdit({
      controller,
      model,
      start: model.getValueLength(),
      text: '\n\n',
      operation: { kind: 'typing', text: '\n\n', group: 'start' }
    })
    offset = applyDocumentEdit({
      controller,
      model,
      start: offset,
      text: '新项',
      operation: { kind: 'typing', text: '新项', group: 'continue' }
    })
    applyDocumentEdit({
      controller,
      model,
      start: 'item\n'.length,
      end: 'item\n\n'.length,
      text: '- ',
      operation: { kind: 'typing', text: '- ', group: 'finish' },
      beforeSelection: { anchor: offset, head: offset }
    })
    applyDocumentEdit({
      controller,
      model,
      start: model.getValueLength(),
      text: '!',
      operation: { kind: 'typing', text: '!' }
    })

    expect(model.getValue()).toBe('item\n- 新项!')
    await adapter.undo(model)
    expect(model.getValue()).toBe('item\n- 新项')
    await adapter.undo(model)
    expect(model.getValue()).toBe('item')
  })
})
