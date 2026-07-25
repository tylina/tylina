import type { RefObject } from 'react'
import type { TableEditorInspection } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import type { EditorState } from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { useSelectedSourceStructureInspection } from '../editor-tools/use-selected-source-structure-inspection'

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
  return useSelectedSourceStructureInspection({
    kind: 'table',
    documentIntelligence,
    editorState,
    editorStateRef,
    sourceRepository,
    selectionInspectionSuspended
  }) as TableEditorInspection | null
}
