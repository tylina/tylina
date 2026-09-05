// @vitest-environment happy-dom

import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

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

function createModel(name: string, contents: string): monaco.editor.ITextModel {
  fixtureId += 1
  return monaco.editor.createModel(
    contents,
    'plaintext',
    monaco.Uri.parse(`file:///workspace/${fixtureId}-${name}.typ`)
  )
}

function typeAtEnd(model: monaco.editor.ITextModel, text: string): void {
  const position = model.getPositionAt(model.getValueLength())
  model.pushEditOperations(
    null,
    [
      {
        range: new monaco.Range(
          position.lineNumber,
          position.column,
          position.lineNumber,
          position.column
        ),
        text
      }
    ],
    () => null
  )
}

describe('MonacoUndoAdapter', () => {
  test('registers one non-splittable atomic element for a multi-model edit', async () => {
    const adapter = new MonacoUndoAdapter()
    const main = createModel('main', 'Main')
    const chapter = createModel('chapter', 'Chapter')

    const applied = adapter.applyAtomicTextEdit({
      label: 'Rename symbol',
      code: 'tylina.workspaceEdit',
      models: [
        { model: main, edits: [{ start: 0, end: 4, insert: 'Index' }] },
        { model: chapter, edits: [{ start: 0, end: 7, insert: 'Section' }] }
      ]
    })

    expect(applied.status).toBe('applied')
    if (applied.status !== 'applied') {
      throw new Error('Expected atomic edit to apply')
    }
    expect((applied.element as { split?: unknown }).split).toBeUndefined()
    expect(main.getValue()).toBe('Index')
    expect(chapter.getValue()).toBe('Section')

    expect(await adapter.undo(chapter)).toEqual({ status: 'applied' })
    expect(main.getValue()).toBe('Main')
    expect(chapter.getValue()).toBe('Chapter')

    expect(await adapter.redo(main)).toEqual({ status: 'applied' })
    expect(main.getValue()).toBe('Index')
    expect(chapter.getValue()).toBe('Section')
  })

  test('rejects a diverged-resource undo without splitting or flushing either history', async () => {
    const adapter = new MonacoUndoAdapter()
    const main = createModel('main', 'Main')
    const chapter = createModel('chapter', 'Chapter')
    adapter.applyAtomicTextEdit({
      label: 'Workspace edit',
      code: 'tylina.workspaceEdit',
      models: [
        { model: main, edits: [{ start: 4, end: 4, insert: '!' }] },
        { model: chapter, edits: [{ start: 7, end: 7, insert: '!' }] }
      ]
    })
    typeAtEnd(chapter, '?')

    const conflict = await adapter.undo(main)

    expect(conflict.status).toBe('conflict')
    expect(main.getValue()).toBe('Main!')
    expect(chapter.getValue()).toBe('Chapter!?')

    expect(await adapter.undo(chapter)).toEqual({ status: 'applied' })
    expect(chapter.getValue()).toBe('Chapter!')
    expect(await adapter.undo(main)).toEqual({ status: 'applied' })
    expect(main.getValue()).toBe('Main')
    expect(chapter.getValue()).toBe('Chapter')
  })

  test('checks the Monaco alternative-version baseline before invoking workspace undo', async () => {
    const adapter = new MonacoUndoAdapter()
    const main = createModel('main', 'Main')
    const chapter = createModel('chapter', 'Chapter')
    adapter.applyAtomicTextEdit({
      label: 'Workspace edit',
      code: 'tylina.workspaceEdit',
      models: [
        { model: main, edits: [{ start: 0, end: 0, insert: 'A' }] },
        { model: chapter, edits: [{ start: 0, end: 0, insert: 'B' }] }
      ]
    })
    const end = chapter.getPositionAt(chapter.getValueLength())
    chapter.applyEdits([
      {
        range: new monaco.Range(end.lineNumber, end.column, end.lineNumber, end.column),
        text: '?'
      }
    ])

    const result = await adapter.undo(main)

    expect(result.status).toBe('conflict')
    expect(main.getValue()).toBe('AMain')
    expect(chapter.getValue()).toBe('BChapter?')
  })

  test('does not clear an existing redo future when atomic apply fails before registration', async () => {
    const adapter = new MonacoUndoAdapter()
    const main = createModel('main', 'Main')
    const chapter = createModel('chapter', 'Chapter')
    typeAtEnd(main, '!')
    await adapter.undo(main)
    expect(main.getValue()).toBe('Main')

    vi.spyOn(chapter, 'applyEdits').mockImplementationOnce(() => {
      throw new Error('fixture apply failure')
    })

    expect(() =>
      adapter.applyAtomicTextEdit({
        label: 'Failing workspace edit',
        code: 'tylina.workspaceEdit',
        models: [
          { model: main, edits: [{ start: 0, end: 0, insert: 'A' }] },
          { model: chapter, edits: [{ start: 0, end: 0, insert: 'B' }] }
        ]
      })
    ).toThrow('fixture apply failure')

    expect(main.getValue()).toBe('Main')
    expect(chapter.getValue()).toBe('Chapter')
    expect(await adapter.redo(main)).toEqual({ status: 'applied' })
    expect(main.getValue()).toBe('Main!')
  })

  test('validates all ranges and duplicate resources before modifying any model', () => {
    const adapter = new MonacoUndoAdapter()
    const main = createModel('main', 'Main')

    expect(
      adapter.applyAtomicTextEdit({
        label: 'Invalid edit',
        code: 'tylina.workspaceEdit',
        models: [{ model: main, edits: [{ start: 0, end: 99, insert: '' }] }]
      })
    ).toMatchObject({ status: 'invalid' })
    expect(
      adapter.applyAtomicTextEdit({
        label: 'Duplicate model',
        code: 'tylina.workspaceEdit',
        models: [
          { model: main, edits: [] },
          { model: main, edits: [] }
        ]
      })
    ).toMatchObject({ status: 'invalid' })
    expect(main.getValue()).toBe('Main')
  })
})
