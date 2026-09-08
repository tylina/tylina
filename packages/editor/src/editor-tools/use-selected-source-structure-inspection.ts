import { useEffect, useState } from 'react'
import { useLatestInspection } from '../async/latest-inspection'
import type { RefObject } from 'react'
import type {
  MermaidEditorInspection,
  TableEditorInspection
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  canResolveSelectedRenderedSelection,
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'

type SourceStructureKind = 'table' | 'mermaid'
type SourceStructureInspection = TableEditorInspection | MermaidEditorInspection

interface InspectionResult {
  selectionKey: string
  inspection: SourceStructureInspection
}

export function useSelectedSourceStructureInspection({
  kind,
  documentIntelligence,
  editorState,
  editorStateRef,
  sourceRepository,
  selectionInspectionSuspended = false
}: {
  kind: SourceStructureKind
  documentIntelligence: Partial<Pick<
    TylinaApi['documentIntelligence'],
    'inspectTable' | 'inspectMermaid'
  >> | undefined
  editorState: EditorState
  editorStateRef: RefObject<EditorState>
  sourceRepository(): MonacoWorkspaceSourceRepository
  selectionInspectionSuspended?: boolean
}): SourceStructureInspection | null {
  const schedule = useLatestInspection(documentIntelligence, editorState.workspace.rootPath, editorState.workspace.mainFilePath)
  const selectionKey = selectionInspectionSuspended
    ? null
    : createInspectableSelectionKey(editorState)
  const [result, setResult] = useState<InspectionResult | null>(null)

  useEffect(() => {
    setResult(null)
    if (!documentIntelligence || !selectionKey) return

    const range = editorState.selectedSourceRange!
    const repository = sourceRepository()
    const snapshot = repository.getSnapshot()
    if (
      editorState.workspace.rootPath !== snapshot.rootPath ||
      editorState.workspace.sourceRevision !== snapshot.sourceRevision ||
      !snapshot.files.has(range.filePath) ||
      !range.filePath.endsWith('.typ')
    ) return
    const workspace = createWorkspaceProviderInput(editorState.workspace)
    const request = {
      workspace,
      filePath: range.filePath,
      startOffset: range.start.offset,
      endOffset: range.end.offset
    }
    let disposed = false

    const cancel = schedule(async () => {
      const inspection = kind === 'table'
        ? documentIntelligence.inspectTable?.(request)
        : documentIntelligence.inspectMermaid?.(request)
      if (!inspection) return
      await inspection.then((value) => {
        if (
          disposed ||
          createInspectableSelectionKey(editorStateRef.current) !== selectionKey ||
          sourceRepository().getSnapshot().revision !== snapshot.revision
        ) return
        setResult({ selectionKey, inspection: value })
      }).catch(() => {
        // Contextual discovery is optional; explicit tool commands still report errors.
      })

    })
    return () => { disposed = true; cancel() }
  }, [documentIntelligence, kind, selectionKey, schedule])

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
