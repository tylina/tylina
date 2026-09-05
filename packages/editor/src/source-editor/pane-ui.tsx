import type { JSX } from 'react'
import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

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
  model,
  sourceSelection,
  diagnosticMarkers,
  languageServiceSession,
  isLanguageServiceDocumentSynced,
  isActive,
  insertionRequest,
  onActivate,
  onCompositionStart,
  onCompositionEnd,
  onUndo,
  onRedo,
  onSelectSourceRange,
  onCaretViewportRectChange,
  onInsertionApplied
}: {
  sourceDocument: SourceEditorDocument
  model: monaco.editor.ITextModel
  sourceSelection: SourceSelection | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  languageServiceSession: SourceEditorLanguageServiceSession | null
  isLanguageServiceDocumentSynced: boolean
  isActive: boolean
  insertionRequest: SourceEditorInsertionRequest | null
  onActivate: () => void
  onCompositionStart: () => void
  onCompositionEnd: () => void
  onUndo: () => unknown
  onRedo: () => unknown
  onSelectSourceRange: (selection: SourceSelection) => void
  onCaretViewportRectChange: (rect: SourceEditorCaretViewportRect | null) => void
  onInsertionApplied: (request: SourceEditorInsertionRequest) => void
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
        model={model}
        sourceSelection={sourceSelection}
        diagnosticMarkers={diagnosticMarkers}
        languageServiceSession={
          sourceDocument.languageId === 'typst' ? languageServiceSession : null
        }
        isLanguageServiceDocumentSynced={isLanguageServiceDocumentSynced}
        isActive={isActive}
        insertionRequest={insertionRequest}
        onActivate={onActivate}
        onCompositionStart={onCompositionStart}
        onCompositionEnd={onCompositionEnd}
        onUndo={onUndo}
        onRedo={onRedo}
        onSelectSourceRange={onSelectSourceRange}
        onCaretViewportRectChange={onCaretViewportRectChange}
        onInsertionApplied={onInsertionApplied}
      />
    </div>
  )
}
