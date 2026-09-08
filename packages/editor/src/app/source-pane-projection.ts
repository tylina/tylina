import { createSourcePaneState, type EditorState } from '../editor/state'
import { bindSourceEditorDocumentToModel } from '../source-editor/model'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'

export function createAppSourcePane(state: EditorState, repository: MonacoWorkspaceSourceRepository, browsing: boolean) {
  const projected = createSourcePaneState(state)
  // A retained Document view must not reopen an old model in the new workspace owner.
  if (browsing) return { sourcePaneState: projected, sourcePaneModel: null }
  const model = repository.getModel(projected.filePath)
  return { sourcePaneModel: model, sourcePaneState: { ...projected, source: model.getValue(),
    document: bindSourceEditorDocumentToModel(projected.document, model) } }
}
