import type { JSX } from 'react'

import type { EditorState } from '../../editor/state'
import { createSourceSelectionForRange } from '../../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../../editor/source-repository/monaco-workspace-source-repository'
import type { SourceEditorDiagnosticMarker } from '../../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../../source-editor/language-service/session'
import {
  bindSourceEditorDocumentToModel,
  createSourceEditorDocument
} from '../../source-editor/model'
import type { DocumentPrefixAreaController } from './use-prefix-area'
import { DocumentPrefixArea } from './ui'

export function ConnectedDocumentPrefixArea({
  state,
  repository,
  controller,
  diagnosticMarkers,
  languageServiceSession,
  onUndo,
  onRedo
}: {
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  controller: DocumentPrefixAreaController
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  languageServiceSession: SourceEditorLanguageServiceSession | null
  onUndo(): unknown
  onRedo(): unknown
}): JSX.Element | null {
  const range = controller.range
  if (!controller.visible || !range || !state.workspace.files[range.filePath]) {
    return null
  }

  const model = repository.getModel(range.filePath)
  const source = model.getValue()
  const sourceDocument = bindSourceEditorDocumentToModel(
    createSourceEditorDocument({ workspace: state.workspace, filePath: range.filePath }),
    model
  )
  const sourceSelection = createSourceSelectionForRange({
    source,
    mainFilePath: range.filePath,
    selectedSourceRange: state.selectedSourceRange
  })

  return (
    <DocumentPrefixArea
      model={model}
      sourceDocument={sourceDocument}
      range={range}
      sourceSelection={sourceSelection}
      diagnosticMarkers={diagnosticMarkers}
      languageServiceSession={languageServiceSession}
      active={state.activeEditingSurface === 'prefix'}
      focusRequest={controller.focusRequest}
      onActivate={controller.activate}
      onTrackedEnd={controller.updateTrackedEnd}
      onCompositionStart={() => repository.beginComposition(range.filePath)}
      onCompositionEnd={() => repository.endComposition(range.filePath)}
      onUndo={onUndo}
      onRedo={onRedo}
      onExitToDocument={controller.exitToDocument}
    />
  )
}
