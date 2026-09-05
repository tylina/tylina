import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourceEditorDiagnosticMarker } from '../../source-editor/language-service/bridge'
import { createMonacoDiagnosticMarkerData } from '../../source-editor/monaco/diagnostics'
import {
  localizeSourceLensDiagnosticMarkers,
  type SourceLensLanguageContext
} from '../language-context'

export function applyLocalizedSourceDiagnosticMarkers({
  model,
  context,
  markers,
  owner
}: {
  model: monaco.editor.ITextModel
  context: SourceLensLanguageContext | null
  markers: SourceEditorDiagnosticMarker[]
  owner: string
}): void {
  if (!context) {
    monaco.editor.setModelMarkers(model, owner, [])
    return
  }

  const localized = localizeSourceLensDiagnosticMarkers({
    context,
    lensUri: model.uri.toString(),
    markers
  })
  monaco.editor.setModelMarkers(
    model,
    owner,
    createMonacoDiagnosticMarkerData({
      model,
      markers: localized,
      severity: {
        error: monaco.MarkerSeverity.Error,
        warning: monaco.MarkerSeverity.Warning,
        information: monaco.MarkerSeverity.Info,
        hint: monaco.MarkerSeverity.Hint
      },
      uri: model.uri.toString()
    }).map((marker) => ({
      ...marker,
      code: marker.code === undefined ? undefined : String(marker.code)
    }))
  )
}
