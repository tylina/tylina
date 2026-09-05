// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { initializeTylinaMonacoServices } from '../../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import {
  applyMonacoSourceSelection,
  createMonacoActiveSourceRangeDecorations
} from '../../../../../../packages/editor/src/source-editor/monaco/ui'

afterEach(() => {
  for (const model of monaco.editor.getModels()) {
    model.dispose()
  }
})

describe('Document selection mirror in Monaco', () => {
  test('uses an exact inline caret instead of Monaco collapsed-range centering', () => {
    initializeTylinaMonacoServices()
    const model = monaco.editor.createModel('alpha', 'plaintext')

    const [decoration] = createMonacoActiveSourceRangeDecorations({
      model,
      sourceSelection: { start: 2, end: 2 }
    })

    expect(decoration?.range.startColumn).toBe(3)
    expect(decoration?.options.beforeContentClassName).toBe('tylinaInactiveSourceCaret')
    expect(decoration?.options.className).toBeUndefined()
    expect(decoration?.options.showIfCollapsed).toBeFalsy()
  })

  test('reveals a passive Document caret without changing Monaco selection or focus', () => {
    initializeTylinaMonacoServices()
    const model = monaco.editor.createModel('alpha\nbeta\ngamma', 'plaintext')
    const editor = {
      revealRangeInCenterIfOutsideViewport: vi.fn(),
      setSelection: vi.fn()
    }
    const decorations = {
      clear: vi.fn(),
      set: vi.fn()
    }

    applyMonacoSourceSelection({
      editor: editor as unknown as monaco.editor.IStandaloneCodeEditor,
      model,
      sourceSelection: { start: 11, end: 11 },
      isActive: false,
      activeRangeDecorations:
        decorations as unknown as monaco.editor.IEditorDecorationsCollection,
      applyingExternalChangeRef: { current: false }
    })

    expect(editor.revealRangeInCenterIfOutsideViewport).toHaveBeenCalledTimes(1)
    expect(editor.setSelection).not.toHaveBeenCalled()
  })
})
