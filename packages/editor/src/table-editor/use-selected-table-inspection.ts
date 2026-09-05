import { useEffect } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { TableEditorInspection } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { isSameSourceRange } from '../editor/source-range'
import { useSelectedSourceStructureInspection } from '../editor-tools/use-selected-source-structure-inspection'
import { createSelectedTableClipboardRange } from './selection-clipboard'

export function useSelectedTableInspection({
  documentIntelligence,
  editorState,
  editorStateRef,
  setEditorState,
  sourceRepository,
  selectionInspectionSuspended
}: {
  documentIntelligence: Pick<TylinaApi['documentIntelligence'], 'inspectTable'> | undefined
  editorState: EditorState
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  selectionInspectionSuspended: boolean
}): TableEditorInspection | null {
  const inspection = useSelectedSourceStructureInspection({
    kind: 'table',
    documentIntelligence,
    editorState,
    editorStateRef,
    sourceRepository,
    selectionInspectionSuspended
  }) as TableEditorInspection | null
  const selectedRange = editorState.selectedSourceRange

  useEffect(() => {
    const rangeWithClipboard = createSelectedTableClipboardRange({
      inspection,
      selectedRange
    })
    if (!rangeWithClipboard) return
    setEditorState((current) => {
      const currentRange = current.selectedSourceRange
      if (
        !currentRange ||
        !isSameSourceRange(currentRange, selectedRange) ||
        currentRange.clipboardText === rangeWithClipboard.clipboardText
      ) {
        return current
      }
      return {
        ...current,
        selectedSourceRange: rangeWithClipboard
      }
    })
  }, [inspection, selectedRange, setEditorState])

  return inspection
}
