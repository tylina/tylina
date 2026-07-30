import { useEffect } from 'react'
import type { RefObject } from 'react'
import type { TableEditorInspection } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useSelectedSourceStructureInspection } from '../editor-tools/use-selected-source-structure-inspection'
import { registerSelectedTableClipboardProjection } from './selection-clipboard'

export function useSelectedTableInspection({
  documentIntelligence,
  editorState,
  editorStateRef,
  sourceRepository,
  selectionInspectionSuspended
}: {
  documentIntelligence: Pick<TylinaApi['documentIntelligence'], 'inspectTable'> | undefined
  editorState: EditorState
  editorStateRef: RefObject<EditorState>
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
  const source = selectedRange
    ? editorState.workspace.files[selectedRange.filePath]?.contents
    : undefined

  useEffect(() => {
    registerSelectedTableClipboardProjection({
      inspection,
      selectedRange,
      source
    })
  }, [inspection, selectedRange, source])

  return inspection
}
