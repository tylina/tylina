import type { JSX } from 'react'

import type { SourceSelection } from './editor-state'
import { MonacoSourceEditor } from './monaco-source-editor-ui'
import type { SourceEditorDiagnosticMarker } from './source-editor-language-service-bridge'
import type { SourceEditorLanguageServiceSession } from './source-editor-language-service-session'
import type { SourceEditorDocument } from './source-editor-model'

export function SourcePane({
  sourceDocument,
  source,
  sourceSelection,
  diagnosticMarkers,
  languageServiceSession,
  isLanguageServiceDocumentSynced,
  isActive,
  onActivate,
  onChange,
  onSelectSourceRange
}: {
  sourceDocument: SourceEditorDocument
  source: string
  sourceSelection: SourceSelection | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  languageServiceSession: SourceEditorLanguageServiceSession | null
  isLanguageServiceDocumentSynced: boolean
  isActive: boolean
  onActivate: () => void
  onChange: (nextSource: string) => void
  onSelectSourceRange: (selection: SourceSelection) => void
}): JSX.Element {
  return (
    <div
      className="sourcePaneShell"
      data-active={isActive ? 'true' : 'false'}
      data-source-uri={sourceDocument.uri}
      data-source-language={sourceDocument.languageId}
      data-source-version={sourceDocument.version}
    >
      <MonacoSourceEditor
        sourceDocument={sourceDocument}
        source={source}
        sourceSelection={sourceSelection}
        diagnosticMarkers={diagnosticMarkers}
        languageServiceSession={languageServiceSession}
        isLanguageServiceDocumentSynced={isLanguageServiceDocumentSynced}
        isActive={isActive}
        onActivate={onActivate}
        onChange={onChange}
        onSelectSourceRange={onSelectSourceRange}
      />
    </div>
  )
}
