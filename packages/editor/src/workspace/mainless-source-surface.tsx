import type { ReactNode } from 'react'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { bindSourceEditorDocumentToModel, createSourceEditorDocument } from '../source-editor/model'
import { SourcePane } from '../source-editor/pane-ui'
import { SplitSurface } from '../split/surface-ui'

/** The ordinary Source surface can edit workspace files without a compile entry or Document view. */
export function MainlessSourceSurface({ workspace, repository, showSource, documentPane }: {
  workspace: PersistedWorkspaceRecord | null
  repository: MonacoWorkspaceSourceRepository
  showSource: boolean
  documentPane: ReactNode
}) {
  const path = workspace?.activeSourceFilePath
  const snapshot = repository.getSnapshot()
  if (!showSource || !workspace || !path || snapshot.rootPath !== workspace.rootPath ||
    !snapshot.files.has(path)) return documentPane
  const model = repository.getModel(path)
  const document = bindSourceEditorDocumentToModel(createSourceEditorDocument({
    workspace: { ...workspace, sourceRevision: snapshot.sourceRevision }, filePath: path
  }), model)
  const history = (direction: 'undo' | 'redo') => {
    if (!repository.hasActiveComposition()) void repository[direction](path)
  }
  return <SplitSurface documentPane={documentPane} sourcePane={<SourcePane
    sourceDocument={document} model={model} sourceSelection={null} diagnosticMarkers={[]}
    languageServiceSession={null} isLanguageServiceDocumentSynced={false}
    isActive insertionRequest={null} onActivate={() => {}}
    onCompositionStart={() => repository.beginComposition(path)}
    onCompositionEnd={() => repository.endComposition(path)}
    onUndo={() => history('undo')} onRedo={() => history('redo')}
    onSelectSourceRange={() => {}} onCaretViewportRectChange={() => {}} onInsertionApplied={() => {}}
  />} />
}
