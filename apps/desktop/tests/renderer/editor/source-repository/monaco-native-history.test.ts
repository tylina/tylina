// @vitest-environment happy-dom

import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { MonacoUndoAdapter } from '../../../../../../packages/editor/src/editor/source-repository/monaco-undo-adapter'
import { initializeTylinaMonacoServices } from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'

const editors: monaco.editor.IStandaloneCodeEditor[] = []
let fixtureId = 0

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    new Proxy(
      {
        webkitBackingStorePixelRatio: 1,
        measureText: () => ({ width: 8 })
      },
      {
        get(target, property) {
          return property in target
            ? target[property as keyof typeof target]
            : () => undefined
        }
      }
    ) as unknown as CanvasRenderingContext2D
  )
  initializeTylinaMonacoServices()
})

afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.dispose()
  }
  for (const model of monaco.editor.getModels()) {
    model.dispose()
  }
})

function createEditor(contents = ''): monaco.editor.IStandaloneCodeEditor {
  fixtureId += 1
  const container = document.createElement('div')
  document.body.append(container)
  const model = monaco.editor.createModel(
    contents,
    'plaintext',
    monaco.Uri.parse(`file:///workspace/native-history-${fixtureId}.typ`)
  )
  const editor = monaco.editor.create(container, {
    dimension: { width: 600, height: 400 },
    model
  })
  editors.push(editor)
  return editor
}

function typeCharacters(editor: monaco.editor.IStandaloneCodeEditor, text: string): void {
  for (const character of text) {
    editor.trigger('keyboard', 'type', { text: character })
  }
}

describe('pinned Monaco native history', () => {
  test('groups ordinary typing at Monaco word and space boundaries', async () => {
    const editor = createEditor()
    const model = editor.getModel()
    if (!model) {
      throw new Error('Expected editor model')
    }
    const adapter = new MonacoUndoAdapter()

    typeCharacters(editor, 'abc def')
    expect(model.getValue()).toBe('abc def')

    await adapter.undo(model)
    expect(model.getValue()).toBe('abc')
    await adapter.undo(model)
    expect(model.getValue()).toBe('')
  })

  test('groups consecutive Backspace as one inverse action after the typing action', async () => {
    const editor = createEditor()
    const model = editor.getModel()
    if (!model) {
      throw new Error('Expected editor model')
    }
    const adapter = new MonacoUndoAdapter()
    typeCharacters(editor, 'test')

    editor.trigger('keyboard', 'deleteLeft', null)
    editor.trigger('keyboard', 'deleteLeft', null)
    editor.trigger('keyboard', 'deleteLeft', null)
    expect(model.getValue()).toBe('t')

    await adapter.undo(model)
    expect(model.getValue()).toBe('test')
    await adapter.undo(model)
    expect(model.getValue()).toBe('')
  })

  test('groups consecutive Delete as one inverse action', async () => {
    const editor = createEditor('test')
    const model = editor.getModel()
    if (!model) {
      throw new Error('Expected editor model')
    }
    const adapter = new MonacoUndoAdapter()
    editor.setPosition({ lineNumber: 1, column: 1 })

    editor.trigger('keyboard', 'deleteRight', null)
    editor.trigger('keyboard', 'deleteRight', null)
    editor.trigger('keyboard', 'deleteRight', null)
    expect(model.getValue()).toBe('t')

    await adapter.undo(model)
    expect(model.getValue()).toBe('test')
  })
})
