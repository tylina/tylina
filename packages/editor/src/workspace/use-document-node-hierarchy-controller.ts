import { useCallback } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type { DocumentNodeHierarchyDirection, SourceRange } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applySelectedSourceRange,
  canDocumentInteractWithSourceRange,
  createSourceRangeForSelection,
  createSourceSelectionForRange,
  type EditorState
} from '../editor/state'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { hasTransientDocumentNodeEditing } from './document-node-action-state'
import {
  validateDocumentSourceCommandCandidate
} from '../editor/source-repository/document-source-candidate'
import type { DocumentNodeMoveOutcome } from './use-document-nodes-controller'

export interface DocumentNodeHierarchyRequest {
  filePath: string
  sourceRevision: number
  range: SourceRange
  nodeId: string
  direction: DocumentNodeHierarchyDirection
}

export function useDocumentNodeHierarchyController({
  api,
  editorStateRef,
  setEditorState,
  sourceRepository,
  hasActiveSourceLens,
  requestDocumentFocus,
  clearNodePreview
}: {
  api: Pick<
    TylinaApi['documentIntelligence'],
    'prepareDocumentNodeHierarchyChange' | 'validateWorkspace'
  > | undefined
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  hasActiveSourceLens(): boolean
  requestDocumentFocus(): void
  clearNodePreview(): void
}): (request: DocumentNodeHierarchyRequest) => Promise<DocumentNodeMoveOutcome> {
  return useCallback(async (
    request: DocumentNodeHierarchyRequest
  ): Promise<DocumentNodeMoveOutcome> => {
    if (!api) return { status: 'failed', detail: 'Tinymist is not ready' }
    const state = editorStateRef.current
    if (state.workspace.sourceRevision !== request.sourceRevision) return { status: 'stale' }
    const repository = sourceRepository()
    if (hasTransientDocumentNodeEditing(state, repository, hasActiveSourceLens)) {
      return { status: 'blocked' }
    }
    const snapshot = repository.getSnapshot()
    const file = snapshot.files.get(request.filePath)
    if (snapshot.sourceRevision !== request.sourceRevision || !file) return { status: 'stale' }
    const source = file.text.getText()
    const beforeSelection = createSourceSelectionForRange({
      source,
      mainFilePath: request.filePath,
      selectedSourceRange: request.range
    })
    if (!beforeSelection || beforeSelection.start === beforeSelection.end) {
      return { status: 'stale' }
    }

    try {
      const plan = await api.prepareDocumentNodeHierarchyChange({
        workspace: projectWorkspaceSourceSnapshot(state, snapshot).workspace,
        filePath: request.filePath,
        nodeId: request.nodeId,
        direction: request.direction
      })
      if (!plan) return { status: 'noop' }
      const current = editorStateRef.current
      const currentSnapshot = repository.getSnapshot()
      const currentFile = currentSnapshot.files.get(request.filePath)
      if (
        sourceRepository() !== repository ||
        currentSnapshot.id !== snapshot.id ||
        currentSnapshot.revision !== snapshot.revision ||
        currentFile?.version !== file.version ||
        currentFile.text.getText() !== source ||
        hasTransientDocumentNodeEditing(current, repository, hasActiveSourceLens)
      ) return { status: 'stale' }

      const candidate = await validateDocumentSourceCommandCandidate({
        provider: api,
        workspace: projectWorkspaceSourceSnapshot(state, snapshot).workspace,
        filePath: request.filePath,
        expectedSource: source,
        plan
      })
      if (!candidate) {
        return { status: 'failed', detail: 'Tinymist returned an invalid hierarchy change' }
      }
      const nextSource = candidate.source
      const validated = editorStateRef.current
      const validatedSnapshot = repository.getSnapshot()
      if (
        sourceRepository() !== repository ||
        validatedSnapshot.id !== snapshot.id ||
        validatedSnapshot.revision !== snapshot.revision ||
        validatedSnapshot.files.get(request.filePath)?.version !== file.version ||
        hasTransientDocumentNodeEditing(
          validated,
          repository,
          hasActiveSourceLens
        )
      ) return { status: 'stale' }
      const selectedSourceRange = createSourceRangeForSelection({
        source: nextSource,
        mainFilePath: request.filePath,
        selection: {
          start: plan.selectionStartOffset,
          end: plan.selectionEndOffset
        }
      })
      if (!selectedSourceRange) {
        return { status: 'failed', detail: 'Tinymist returned an invalid node selection' }
      }

      const result = repository.applyWorkspaceTextEdit({
        workspaceId: currentSnapshot.id,
        workspaceRevision: currentSnapshot.revision,
        label: request.direction === 'indent'
          ? 'Indent document node'
          : 'Outdent document node',
        code: `tylina.documentNodes.${request.direction}`,
        files: [{
          filePath: request.filePath,
          fileVersion: currentFile.version,
          beforeSelections: [{ anchor: beforeSelection.start, head: beforeSelection.end }],
          afterSelections: [{
            anchor: plan.selectionStartOffset,
            head: plan.selectionEndOffset
          }],
          edits: plan.edits.map((edit) => ({
            start: edit.startOffset,
            end: edit.endOffset,
            insert: edit.replacement
          }))
        }]
      })
      if (result.status === 'stale') return { status: 'stale' }
      if (result.status === 'noop') return { status: 'noop' }
      if (result.status === 'invalid') return { status: 'failed', detail: result.reason }

      clearNodePreview()
      setEditorState((latest) => ({
        ...applySelectedSourceRange(
          projectWorkspaceSourceSnapshot(latest, result.snapshot),
          selectedSourceRange
        ),
        sourceLensPreview: null,
        documentNodeDragPreview: null,
        documentComposition: null,
        documentAnchor: null,
        compileError: null
      }))
      if (
        current.activeEditingSurface === 'document' &&
        canDocumentInteractWithSourceRange(current, request.range)
      ) requestDocumentFocus()
      return { status: 'applied' }
    } catch (error) {
      return {
        status: 'failed',
        detail: error instanceof Error ? error.message : String(error)
      }
    }
  }, [
    api,
    clearNodePreview,
    editorStateRef,
    hasActiveSourceLens,
    requestDocumentFocus,
    setEditorState,
    sourceRepository
  ])
}
