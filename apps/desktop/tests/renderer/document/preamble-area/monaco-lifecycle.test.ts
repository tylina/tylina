// @vitest-environment happy-dom

import { afterEach, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { clearDocumentPreambleAreaDecorations } from '../../../../../../packages/editor/src/document/preamble-area/monaco-lifecycle'

describe('Document Preamble Monaco lifecycle', () => {
  afterEach(() => {
    for (const model of monaco.editor.getModels()) model.dispose()
  })

  test('does not clear editor decorations after the draft model is disposed', () => {
    const model = monaco.editor.createModel(
      '#set page(width: 10cm)',
      'typst',
      monaco.Uri.parse('file:///workspace/main.typ')
    )
    const hiddenSuffixDecorations = { clear: vi.fn() }
    model.dispose()

    expect(() => clearDocumentPreambleAreaDecorations({
      model,
      hiddenSuffixDecorations: hiddenSuffixDecorations as unknown as
        monaco.editor.IEditorDecorationsCollection
    })).not.toThrow()
    expect(hiddenSuffixDecorations.clear).not.toHaveBeenCalled()
  })
})
