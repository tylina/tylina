import type { SourceEditorDiagnosticMarker } from '../language-service/bridge'
import { isSameMonacoSourceEditorUri } from '../uri'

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

export interface MonacoDiagnosticHoverContent {
  value: string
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
    .filter((marker) => !uri || isSameMonacoSourceEditorUri(marker.uri, uri))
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

export function createMonacoDiagnosticHoverContents({
  markers,
  offset,
  uri
}: {
  markers: SourceEditorDiagnosticMarker[]
  offset: number
  uri?: string
}): MonacoDiagnosticHoverContent[] {
  return markers
    .filter((marker) => !uri || isSameMonacoSourceEditorUri(marker.uri, uri))
    .filter((marker) => diagnosticContainsOffset(marker, offset))
    .map((marker) => ({
      value: `**${createDiagnosticHoverTitle(marker)}**: ${marker.message}`
    }))
}

function clampOffset(offset: number, model: MonacoDiagnosticModelLike): number {
  return Math.max(0, Math.min(offset, model.getValueLength()))
}

function diagnosticContainsOffset(marker: SourceEditorDiagnosticMarker, offset: number): boolean {
  const start = Math.min(marker.sourceSelection.start, marker.sourceSelection.end)
  const end = Math.max(marker.sourceSelection.start, marker.sourceSelection.end)
  return start === end ? offset === start : offset >= start && offset < end
}

function createDiagnosticHoverTitle(marker: SourceEditorDiagnosticMarker): string {
  const source = marker.source ? `${capitalize(marker.source)} ` : ''
  const severity = marker.source ? marker.severity : capitalize(marker.severity)
  const code = marker.code === undefined ? '' : ` ${String(marker.code)}`
  return `${source}${severity}${code}`.trim()
}

function capitalize(value: string): string {
  return value.length === 0 ? value : `${value[0]?.toUpperCase()}${value.slice(1)}`
}
