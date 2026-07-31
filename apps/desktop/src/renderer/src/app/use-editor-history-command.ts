import { useCallback, type MutableRefObject } from 'react'

import {
  createSourcePaneState,
  type EditorState
} from '../editor/state'
import type {
  EditorSourceRuntime
} from '../editor/source-repository/editor-source-runtime'
import { runActiveMonacoEditorHistory } from '../source-editor/monaco/active-editor-command'

export type EditorHistoryDirection = 'undo' | 'redo'

interface EditorHistorySurface {
  isOpen: boolean
  undo: () => void
  redo: () => void
}

export function useEditorHistoryCommand({
  tableEditor,
  sourceLensDraftRef,
  requestSourceLensHistory,
  editorStateRef,
  editorSourceRuntimeRef
}: {
  tableEditor: EditorHistorySurface
  sourceLensDraftRef: MutableRefObject<unknown | null>
  requestSourceLensHistory: (direction: EditorHistoryDirection) => void
  editorStateRef: MutableRefObject<EditorState>
  editorSourceRuntimeRef: MutableRefObject<EditorSourceRuntime>
}): (direction: EditorHistoryDirection) => void {
  return useCallback((direction: EditorHistoryDirection): void => {
    if (tableEditor.isOpen) {
      tableEditor[direction]()
      return
    }
    if (sourceLensDraftRef.current) {
      requestSourceLensHistory(direction)
      return
    }
    if (editorStateRef.current.activeEditingSurface === 'preamble') {
      runActiveMonacoEditorHistory(direction)
      return
    }
    const repository = editorSourceRuntimeRef.current.repository
    if (
      editorStateRef.current.documentComposition ||
      repository.hasActiveComposition()
    ) {
      return
    }
    const state = editorStateRef.current
    const filePath = state.activeEditingSurface === 'source'
      ? createSourcePaneState(state).filePath
      : state.selectedSourceRange?.filePath
    void repository[direction](filePath ?? state.workspace.mainFilePath)
  }, [
    editorSourceRuntimeRef,
    editorStateRef,
    requestSourceLensHistory,
    sourceLensDraftRef,
    tableEditor
  ])
}
