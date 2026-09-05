import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceEditorDiagnosticMarker } from '../language-service/bridge'
import type { SourceEditorDocument } from '../model'
import { createMonacoDiagnosticMarkerData } from './diagnostics'

const SOURCE_EDITOR_DIAGNOSTIC_MARKER_OWNER = 'tylina-source-editor-lsp'
const modelRetainCounts = new WeakMap<monaco.editor.ITextModel, number>()

export function retainMonacoSourceDiagnosticMarkers(
  model: monaco.editor.ITextModel
): monaco.IDisposable {
  modelRetainCounts.set(model, (modelRetainCounts.get(model) ?? 0) + 1)
  let disposed = false
  return {
    dispose() {
      if (disposed) return
      disposed = true
      const nextCount = Math.max(0, (modelRetainCounts.get(model) ?? 1) - 1)
      if (nextCount > 0) {
        modelRetainCounts.set(model, nextCount)
        return
      }
      modelRetainCounts.delete(model)
      if (!model.isDisposed()) {
        monaco.editor.setModelMarkers(model, SOURCE_EDITOR_DIAGNOSTIC_MARKER_OWNER, [])
      }
    }
  }
}

export function applyMonacoSourceDiagnosticMarkers({
  model,
  sourceDocument,
  diagnosticMarkers
}: {
  model: monaco.editor.ITextModel
  sourceDocument: SourceEditorDocument
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
}): void {
  monaco.editor.setModelMarkers(
    model,
    SOURCE_EDITOR_DIAGNOSTIC_MARKER_OWNER,
    createMonacoDiagnosticMarkerData({
      model,
      markers: diagnosticMarkers,
      uri: sourceDocument.uri,
      severity: {
        error: monaco.MarkerSeverity.Error,
        warning: monaco.MarkerSeverity.Warning,
        information: monaco.MarkerSeverity.Info,
        hint: monaco.MarkerSeverity.Hint
      }
    }).map((marker) => ({
      ...marker,
      code: marker.code === undefined ? undefined : String(marker.code)
    }))
  )
}
