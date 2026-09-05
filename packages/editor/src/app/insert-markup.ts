import { useCallback, type RefObject } from 'react'

import type { InsertMarkupCommand } from '@tylina/editor-host/editor-commands'
import type { EditorState } from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import { insertIntoActiveMonacoEditor } from '../source-editor/monaco/active-editor-command'

export function useInsertMarkupAction({
  editorStateRef,
  sourceLensDraftRef,
  documentSourceCommandsRef
}: {
  editorStateRef: RefObject<EditorState>
  sourceLensDraftRef: RefObject<unknown | null>
  documentSourceCommandsRef: RefObject<DocumentSourceCommands | null>
}): (command: InsertMarkupCommand) => void {
  return useCallback((command: InsertMarkupCommand): void => {
    const state = editorStateRef.current
    if (
      sourceLensDraftRef.current ||
      state.activeEditingSurface === 'source' ||
      state.activeEditingSurface === 'preamble'
    ) {
      insertIntoActiveMonacoEditor(command)
      return
    }
    documentSourceCommandsRef.current?.insertMarkup(command)
  }, [documentSourceCommandsRef, editorStateRef, sourceLensDraftRef])
}
