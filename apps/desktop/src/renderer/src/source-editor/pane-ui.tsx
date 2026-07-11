import type { JSX } from 'react'

import type { SourceSelection } from '../editor/state'
import { MonacoSourceEditor } from './monaco/ui'
import type { SourceEditorDiagnosticMarker } from './language-service/bridge'
import type { SourceEditorLanguageServiceSession } from './language-service/session'
import type {
  SourceEditorCaretViewportRect,
  SourceEditorDocument,
  SourceEditorInsertionRequest
} from './model'

export function SourcePane({
  sourceDocument,
  source,
  sourceSelection,
  diagnosticMarkers,
  languageServiceSession,
  isLanguageServiceDocumentSynced,
  isActive,
  insertionRequest,
  onActivate,
  onChange,
  onSelectSourceRange,
  onCaretViewportRectChange,
  onInsertionApplied
}: {
  sourceDocument: SourceEditorDocument
  source: string
  sourceSelection: SourceSelection | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  languageServiceSession: SourceEditorLanguageServiceSession | null
  isLanguageServiceDocumentSynced: boolean
  isActive: boolean
  insertionRequest: SourceEditorInsertionRequest | null
  onActivate: () => void
  onChange: (nextSource: string) => void
  onSelectSourceRange: (selection: SourceSelection) => void
  onCaretViewportRectChange: (rect: SourceEditorCaretViewportRect | null) => void
  onInsertionApplied: (requestId: number) => void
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
        insertionRequest={insertionRequest}
        onActivate={onActivate}
        onChange={onChange}
        onSelectSourceRange={onSelectSourceRange}
        onCaretViewportRectChange={onCaretViewportRectChange}
        onInsertionApplied={onInsertionApplied}
      />
    </div>
  )
}
