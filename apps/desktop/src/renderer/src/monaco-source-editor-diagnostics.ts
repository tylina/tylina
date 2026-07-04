import type { SourceEditorDiagnosticMarker } from './source-editor-language-service-bridge'

export interface MonacoDiagnosticModelLike {
  getValueLength(): number
  getPositionAt(offset: number): MonacoDiagnosticPosition
}

export interface MonacoDiagnosticPosition {
  lineNumber: number
  column: number
}

export interface MonacoDiagnosticSeverityMap {
  error: number
  warning: number
  information: number
  hint: number
}

export interface MonacoDiagnosticMarkerData {
  startLineNumber: number
  startColumn: number
  endLineNumber: number
  endColumn: number
  severity: number
  message: string
  source?: string
  code?: string | number
}

export function createMonacoDiagnosticMarkerData({
  model,
  markers,
  severity,
  uri
}: {
  model: MonacoDiagnosticModelLike
  markers: SourceEditorDiagnosticMarker[]
  severity: MonacoDiagnosticSeverityMap
  uri?: string
}): MonacoDiagnosticMarkerData[] {
  return markers
    .filter((marker) => !uri || marker.uri === uri)
    .map((marker) => {
      const startOffset = clampOffset(marker.sourceSelection.start, model)
      const endOffset = clampOffset(marker.sourceSelection.end, model)
      const start = model.getPositionAt(Math.min(startOffset, endOffset))
      const end = model.getPositionAt(Math.max(startOffset, endOffset))

      return {
        startLineNumber: start.lineNumber,
        startColumn: start.column,
        endLineNumber: end.lineNumber,
        endColumn: end.column,
        severity: severity[marker.severity],
        message: marker.message,
        ...(marker.source ? { source: marker.source } : {}),
        ...(marker.code !== undefined ? { code: marker.code } : {})
      }
    })
}

function clampOffset(offset: number, model: MonacoDiagnosticModelLike): number {
  return Math.max(0, Math.min(offset, model.getValueLength()))
}
