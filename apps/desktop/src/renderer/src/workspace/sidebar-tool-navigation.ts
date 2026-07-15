import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  applyDocumentTargetMoveIntent,
  applySelectedSourceRange,
  createDocumentTargetMoveIntent,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createSourceRangeForSelection,
  type EditorState,
  type SourceSelection
} from '../editor/state'

type SidebarNavigationProvider = Pick<
  TylinaApi['documentIntelligence'],
  'documentTargetForSourceOffset'
>

export function navigateFromWorkspaceSidebarTool({
  documentIntelligence,
  editorStateRef,
  setEditorState,
  filePath,
  selection,
  requestDocumentFocus
}: {
  documentIntelligence: SidebarNavigationProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  filePath: string
  selection: SourceSelection
  requestDocumentFocus: () => void
}): void {
  const sourceState = editorStateRef.current
  const source = sourceState.workspace.files[filePath]?.contents
  if (source === undefined) return
  const range = createSourceRangeForSelection({
    source,
    mainFilePath: filePath,
    selection
  })
  if (!range) return

  if (documentIntelligence && filePath === sourceState.workspace.mainFilePath) {
    setEditorState((currentState) => {
      const selectedState = applySelectedSourceRange(currentState, range)
      return {
        ...selectedState,
        mode: selectedState.mode === 'source' ? 'split' : selectedState.mode,
        activeEditingSurface: 'document'
      }
    })
    requestDocumentFocus()

    const requestKey = createEditorCompileRequestKey(sourceState)
    const workspace = createEditorCompileWorkspace(sourceState)
    void documentIntelligence.documentTargetForSourceOffset({
      workspace,
      filePath,
      offset: range.start.offset,
      context: {
        selectedStartOffset: range.start.offset,
        selectedEndOffset: range.end.offset,
        originStartOffset: range.start.offset,
        originEndOffset: range.end.offset,
        direction: 'right',
        intent: 'select'
      }
    }).catch(() => null).then((target) => {
      setEditorState((currentState) => {
        if (
          createEditorCompileRequestKey(currentState) !== requestKey ||
          currentState.workspace.mainFilePath !== filePath
        ) {
          return currentState
        }
        const targetedState = target
          ? applyDocumentTargetMoveIntent(
              currentState,
              createDocumentTargetMoveIntent({
                candidateRange: range,
                direction: 'right',
                target
              })
            ) ?? currentState
          : applySelectedSourceRange(currentState, range)
        return { ...targetedState, activeEditingSurface: 'document' }
      })
    })
    return
  }

  setEditorState((currentState) => ({
    ...applySelectedSourceRange(currentState, range),
    mode: 'split',
    activeEditingSurface: 'source'
  }))
}
