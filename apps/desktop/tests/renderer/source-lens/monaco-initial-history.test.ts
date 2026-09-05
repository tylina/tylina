// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { seedSourceLensInitialHistory } from '../../../../../packages/editor/src/source-lens/monaco/initial-history'

afterEach(() => {
  for (const model of monaco.editor.getModels()) model.dispose()
})

describe('pending Source Lens Monaco history', () => {
  test('makes text accepted before Monaco mounted independently undoable', async () => {
    const model = monaco.editor.createModel('#')

    seedSourceLensInitialHistory({
      model,
      initialValue: '#',
      initialSelection: { start: 1, end: 1 },
      value: '#value',
      selection: { start: 6, end: 6 }
    })

    expect(model.getValue()).toBe('#value')
    await model.undo()
    expect(model.getValue()).toBe('#')
    await model.redo()
    expect(model.getValue()).toBe('#value')
  })
})
