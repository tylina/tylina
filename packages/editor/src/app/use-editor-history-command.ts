import { useEditorHost } from './editor-host'
import { isRedoShortcut, isUndoShortcut } from '../document/keyboard-shortcuts'
import { useCallback, useEffect, type MutableRefObject } from 'react'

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
  editorSourceRuntimeRef, getMainlessHistoryTarget
}: {
  getMainlessHistoryTarget?(): string | null
  tableEditor: EditorHistorySurface
  sourceLensDraftRef: MutableRefObject<unknown | null>
  requestSourceLensHistory: (direction: EditorHistoryDirection) => void
  editorStateRef: MutableRefObject<EditorState>
  editorSourceRuntimeRef: MutableRefObject<EditorSourceRuntime>
}): (direction: EditorHistoryDirection) => void {
  const sourceHistory = useEditorHost()?.sourceHistory
  const runHistory = useCallback((direction: EditorHistoryDirection): void => {
    const browsingTarget = getMainlessHistoryTarget?.()
    if (browsingTarget) {
      const repository = editorSourceRuntimeRef.current.repository
      if (!repository.hasActiveComposition()) void repository[direction](browsingTarget)
      return
    }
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
    if (sourceHistory) { sourceHistory.run(direction, filePath ?? state.workspace.mainFilePath ?? undefined); return }
    void repository[direction](filePath ?? state.workspace.mainFilePath)
  }, [
    sourceHistory,
    editorSourceRuntimeRef,
    getMainlessHistoryTarget,
    editorStateRef,
    requestSourceLensHistory,
    sourceLensDraftRef,
    tableEditor
  ])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      const target = event.target
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"]')) return
      const direction = isUndoShortcut(event) ? 'undo' : isRedoShortcut(event) ? 'redo' : null
      if (!direction) return
      event.preventDefault()
      runHistory(direction)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [runHistory])
  return runHistory

}
