import type { EditorState } from '../../editor/state'
import { createSourceSelectionForRange } from '../../editor/state'
import { createSourceEditorDocument } from '../../source-editor/model'
import {
  createSourceLensLanguageContext,
  type SourceLensLanguageContext
} from '../../source-lens/language-context'
import type { DocumentPreambleAreaController } from './use-preamble-area'

export function createDocumentPreambleLanguageContext({
  state,
  controller
}: {
  state: EditorState
  controller: DocumentPreambleAreaController
}): SourceLensLanguageContext | null {
  const range = controller.range
  const value = controller.draftSource
  const sessionId = controller.sessionId
  if (!controller.visible || !range || value === null || sessionId === null ||
      !state.workspace.files[range.filePath]) return null

  const sourceSelection = createSourceSelectionForRange({
    source: value,
    mainFilePath: range.filePath,
    selectedSourceRange: state.selectedSourceRange
  }) ?? { start: range.end.offset, end: range.end.offset }
  const document = createSourceEditorDocument({
    workspace: state.workspace,
    filePath: range.filePath
  })
  return createSourceLensLanguageContext({
    sessionId,
    document,
    replaceRange: { start: 0, end: document.text.length },
    value,
    selection: sourceSelection,
    version: state.workspace.sourceRevision + 2 +
      (state.preamblePreview?.draftRevision ?? 0)
  })
}
