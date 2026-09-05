import type { JSX } from 'react'
import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { SourcePaneState, SourceSelection } from '../editor/source-pane'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import {
  acknowledgeVisualSourceToolInsertion,
  getVisualSourceToolInsertionRequest
} from '../editor-tools/visual-source-tool-routing'
import type { useVisualSourceTools } from '../editor-tools/visual-source-tools'
import type { useSymbolPaletteController } from '../symbols/use-symbol-palette-controller'
import type { SourceEditorDiagnosticMarker } from './language-service/bridge'
import type { SourceEditorLanguageServiceSession } from './language-service/session'
import type { SourceEditorLanguageServiceSyncState } from './language-service/use-session'
import { SourcePane } from './pane-ui'

export function ConnectedSourcePane({
  sourcePaneState,
  model,
  diagnosticMarkers,
  languageServiceSession,
  syncedDocument,
  isActive,
  repository,
  visualTools,
  symbolPalette,
  onActivate,
  onHistory,
  onSelectSourceRange
}: {
  sourcePaneState: SourcePaneState
  model: monaco.editor.ITextModel
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  languageServiceSession: SourceEditorLanguageServiceSession | null
  syncedDocument: SourceEditorLanguageServiceSyncState['syncedDocument']
  isActive: boolean
  repository: MonacoWorkspaceSourceRepository
  visualTools: ReturnType<typeof useVisualSourceTools>
  symbolPalette: ReturnType<typeof useSymbolPaletteController>
  onActivate(): void
  onHistory(direction: 'undo' | 'redo'): unknown
  onSelectSourceRange(filePath: string, source: string, selection: SourceSelection): void
}): JSX.Element {
  return (
    <SourcePane
      sourceDocument={sourcePaneState.document}
      model={model}
      sourceSelection={sourcePaneState.sourceSelection}
      diagnosticMarkers={diagnosticMarkers}
      languageServiceSession={languageServiceSession}
      isLanguageServiceDocumentSynced={
        syncedDocument?.uri === sourcePaneState.document.uri &&
        syncedDocument.version === sourcePaneState.document.version
      }
      isActive={isActive}
      insertionRequest={
        getVisualSourceToolInsertionRequest(visualTools) ??
        symbolPalette.sourceInsertionRequest
      }
      onActivate={onActivate}
      onCompositionStart={() => repository.beginComposition(sourcePaneState.filePath)}
      onCompositionEnd={() => repository.endComposition(sourcePaneState.filePath)}
      onUndo={() => onHistory('undo')}
      onRedo={() => onHistory('redo')}
      onSelectSourceRange={(selection) =>
        onSelectSourceRange(sourcePaneState.filePath, model.getValue(), selection)}
      onCaretViewportRectChange={symbolPalette.recordSourceCaretViewportRect}
      onInsertionApplied={(request) => {
        if (request.owner === 'symbol-palette') {
          symbolPalette.acknowledgeSourceInsertion(request.id)
        } else {
          acknowledgeVisualSourceToolInsertion(visualTools, request)
        }
      }}
    />
  )
}
