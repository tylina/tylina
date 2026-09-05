// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import {
  applyMonacoSourceDiagnosticMarkers,
  retainMonacoSourceDiagnosticMarkers
} from '../../../../../../packages/editor/src/source-editor/monaco/diagnostic-marker-registry'

describe('shared Monaco diagnostic markers', () => {
  afterEach(() => {
    for (const model of monaco.editor.getModels()) model.dispose()
  })

  test('keeps markers until the final view of a shared model is disposed', () => {
    const uri = monaco.Uri.parse('file:///workspace/main.typ')
    const model = monaco.editor.createModel('Text', 'typst', uri)
    const sourceView = retainMonacoSourceDiagnosticMarkers(model)
    const prefixView = retainMonacoSourceDiagnosticMarkers(model)
    applyMonacoSourceDiagnosticMarkers({
      model,
      sourceDocument: {
        filePath: '/workspace/main.typ',
        uri: uri.toString(),
        languageId: 'typst',
        version: model.getVersionId(),
        text: model.getValue()
      },
      diagnosticMarkers: [{
        uri: uri.toString(),
        sourceSelection: { start: 0, end: 4 },
        severity: 'warning',
        message: 'Shared diagnostic'
      }]
    })

    expect(monaco.editor.getModelMarkers({ resource: uri })).toHaveLength(1)
    sourceView.dispose()
    expect(monaco.editor.getModelMarkers({ resource: uri })).toHaveLength(1)
    prefixView.dispose()
    expect(monaco.editor.getModelMarkers({ resource: uri })).toHaveLength(0)
  })

  test('releases a marker lease after the shared model is already disposed', () => {
    const model = monaco.editor.createModel(
      'Text',
      'typst',
      monaco.Uri.parse('file:///workspace/disposed.typ')
    )
    const retainer = retainMonacoSourceDiagnosticMarkers(model)
    model.dispose()

    expect(() => retainer.dispose()).not.toThrow()
  })
})
