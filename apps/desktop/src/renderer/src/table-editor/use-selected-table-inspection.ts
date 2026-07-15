import { useEffect, useState } from 'react'
import type { RefObject } from 'react'
import type { TableEditorInspection } from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  canResolveSelectedRenderedSelection,
  type EditorState
} from '../editor/state'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'

interface InspectionResult {
  selectionKey: string
  inspection: TableEditorInspection
}

export function useSelectedTableInspection({
  documentIntelligence,
  editorState,
  editorStateRef,
  sourceRepository
}: {
  documentIntelligence: Pick<TylinaApi['documentIntelligence'], 'inspectTable'> | undefined
  editorState: EditorState
  editorStateRef: RefObject<EditorState>
  sourceRepository(): MonacoWorkspaceSourceRepository
}): TableEditorInspection | null {
  const selectionKey = createInspectableSelectionKey(editorState)
  const [result, setResult] = useState<InspectionResult | null>(null)

  useEffect(() => {
    setResult(null)
    if (!documentIntelligence || !selectionKey) return

    const range = editorState.selectedSourceRange!
    const repository = sourceRepository()
    const snapshot = repository.getSnapshot()
    if (
      editorState.workspace.rootPath !== snapshot.rootPath ||
      editorState.workspace.sourceRevision !== snapshot.revision ||
      !snapshot.files.has(range.filePath) ||
      !range.filePath.endsWith('.typ')
    ) return
    const workspace = projectWorkspaceSourceSnapshot(editorState, snapshot).workspace
    let disposed = false

    void documentIntelligence.inspectTable({
      workspace,
      filePath: range.filePath,
      startOffset: range.start.offset,
      endOffset: range.end.offset
    }).then((inspection) => {
      if (
        disposed ||
        createInspectableSelectionKey(editorStateRef.current) !== selectionKey ||
        sourceRepository().getSnapshot().revision !== snapshot.revision
      ) return
      setResult({ selectionKey, inspection })
    }).catch(() => {
      // Contextual discovery is optional; the explicit table command still reports errors.
    })

    return () => { disposed = true }
  }, [documentIntelligence, selectionKey])

  return result?.selectionKey === selectionKey && result.inspection.existing
    ? result.inspection
    : null
}

function createInspectableSelectionKey(state: EditorState): string | null {
  if (
    !canResolveSelectedRenderedSelection(state) ||
    state.selectedRenderedSelectionBoxes.length === 0
  ) return null
  const range = state.selectedSourceRange

  return [
    state.workspace.rootPath,
    state.workspace.sourceRevision,
    range.filePath,
    range.start.offset,
    range.end.offset
  ].join(':')
}
