import type { JSX } from 'react'

import type { EditorState } from '../../editor/state'
import { createSourceSelectionForRange } from '../../editor/state'
import type { SourceEditorDiagnosticMarker } from '../../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../../source-editor/language-service/session'
import type { DocumentPreambleAreaController } from './use-preamble-area'
import { DocumentPreambleArea } from './ui'
import { createDocumentPreambleLanguageContext } from './language-context'

export function ConnectedDocumentPreambleArea({
  state,
  controller,
  diagnosticMarkers,
  languageServiceSession
}: {
  state: EditorState
  controller: DocumentPreambleAreaController
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  languageServiceSession: SourceEditorLanguageServiceSession | null
}): JSX.Element | null {
  const range = controller.range
  const value = controller.draftSource
  const sessionId = controller.sessionId
  if (!controller.visible || !range || value === null || sessionId === null || !controller.inputModel ||
      !state.workspace.files[range.filePath]) return null

  const sourceSelection = createSourceSelectionForRange({
    source: value,
    mainFilePath: range.filePath,
    selectedSourceRange: state.selectedSourceRange
  }) ?? { start: range.end.offset, end: range.end.offset }
  const languageContext = createDocumentPreambleLanguageContext({ state, controller })
  if (!languageContext) return null

  return (
    <DocumentPreambleArea
      inputModel={controller.inputModel}
      value={value}
      sessionId={sessionId}
      languageContext={languageContext}
      range={range}
      sourceSelection={sourceSelection}
      diagnosticMarkers={diagnosticMarkers}
      languageServiceSession={languageServiceSession}
      active={state.activeEditingSurface === 'preamble'}
      focusRequest={controller.focusRequest}
      onActivate={controller.activate}
      onChange={controller.changeDraft}
      onCancel={controller.cancel}
      onExitToDocument={controller.exitToDocument}
    />
  )
}
