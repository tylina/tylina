import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type {
  DocumentNodeMovePosition,
  SourceCommandPlan,
  SourceRange
} from '@tylina/document-intelligence'

import type {
  RenderedSelectionBox,
  TylinaApi
} from '../../../shared/document-intelligence'
import {
  applySelectedSourceRange,
  canDocumentInteractWithSourceRange,
  createSourceRangeForSelection,
  type EditorState
} from '../editor/state'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'

type DocumentNodesControllerApi = Pick<
  TylinaApi['documentIntelligence'],
  'prepareDocumentNodeMove' | 'renderedSelectionBoxesForSourceRange'
>

export interface DocumentNodeMoveRequest {
  filePath: string
  nodeId: string
  targetId: string
  position: DocumentNodeMovePosition
}

export type DocumentNodeMoveOutcome =
  | { status: 'applied' }
  | { status: 'noop' }
  | { status: 'stale' }
  | { status: 'blocked' }
  | { status: 'failed'; detail: string }

export function useDocumentNodesController({
  api,
  hasActiveSourceLens,
  editorState,
  editorStateRef,
  setEditorState,
  sourceRepository
}: {
  api: DocumentNodesControllerApi | undefined
  hasActiveSourceLens: () => boolean
  editorState: EditorState
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
}): {
  previewBoxes: RenderedSelectionBox[]
  previewNode: (range: SourceRange | null) => void
  moveNode: (request: DocumentNodeMoveRequest) => Promise<DocumentNodeMoveOutcome>
} {
  const [previewBoxes, setPreviewBoxes] = useState<RenderedSelectionBox[]>([])
  const previewRequestIdRef = useRef(0)

  const previewNode = useCallback((range: SourceRange | null): void => {
    const requestId = ++previewRequestIdRef.current
    setPreviewBoxes([])
    const state = editorStateRef.current
    if (!range || !api || !canPreviewDocumentNode(state, range, hasActiveSourceLens)) return
    const workspace = state.workspace
    void api.renderedSelectionBoxesForSourceRange({
      workspace,
      filePath: range.filePath,
      startOffset: range.start.offset,
      endOffset: range.end.offset
    }).then((boxes) => {
      const current = editorStateRef.current
      if (
        previewRequestIdRef.current !== requestId ||
        current.workspace.rootPath !== workspace.rootPath ||
        current.workspace.sourceRevision !== workspace.sourceRevision ||
        current.workspace.renderGeneration !== workspace.renderGeneration ||
        !canPreviewDocumentNode(current, range, hasActiveSourceLens)
      ) return
      setPreviewBoxes(boxes)
    }).catch(() => {
      if (previewRequestIdRef.current === requestId) setPreviewBoxes([])
    })
  }, [api, editorStateRef, hasActiveSourceLens])

  useEffect(() => {
    previewRequestIdRef.current += 1
    setPreviewBoxes([])
  }, [
    editorState.workspace.rootPath,
    editorState.workspace.sourceRevision,
    editorState.workspace.renderGeneration,
    editorState.preview.kind,
    editorState.sourceLensPreview,
    editorState.documentComposition,
    editorState.documentAnchor
  ])

  const moveNode = useCallback(async (
    request: DocumentNodeMoveRequest
  ): Promise<DocumentNodeMoveOutcome> => {
    if (!api) return { status: 'failed', detail: 'Tinymist is not ready' }
    const state = editorStateRef.current
    const repository = sourceRepository()
    if (hasTransientSourceEditing(state, repository, hasActiveSourceLens)) {
      return { status: 'blocked' }
    }
    const snapshot = repository.getSnapshot()
    const file = snapshot.files.get(request.filePath)
    if (!file) return { status: 'stale' }
    const workspace = projectWorkspaceSourceSnapshot(state, snapshot).workspace

    try {
      const plan = await api.prepareDocumentNodeMove({ workspace, ...request })
      if (!plan) return { status: 'noop' }
      const current = editorStateRef.current
      const currentSnapshot = repository.getSnapshot()
      const currentFile = currentSnapshot.files.get(request.filePath)
      if (
        currentSnapshot.id !== snapshot.id ||
        currentSnapshot.revision !== snapshot.revision ||
        currentFile?.version !== file.version ||
        hasTransientSourceEditing(current, repository, hasActiveSourceLens)
      ) return { status: 'stale' }

      const nextSource = applyDocumentNodeMovePlan(file.text.getText(), plan)
      if (nextSource === null) {
        return { status: 'failed', detail: 'Tinymist returned an invalid node move' }
      }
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
        label: 'Move document node',
        code: 'tylina.documentNodes.move',
        files: [{
          filePath: request.filePath,
          fileVersion: currentFile.version,
          edits: plan.edits.map((edit) => ({
            start: edit.startOffset,
            end: edit.endOffset,
            insert: edit.replacement
          }))
        }]
      })
      if (result.status === 'stale') return { status: 'stale' }
      if (result.status === 'noop') return { status: 'noop' }
      if (result.status === 'invalid') {
        return { status: 'failed', detail: result.reason }
      }

      previewRequestIdRef.current += 1
      setPreviewBoxes([])
      setEditorState((latest) => ({
        ...applySelectedSourceRange(
          projectWorkspaceSourceSnapshot(latest, result.snapshot),
          selectedSourceRange
        ),
        sourceLensPreview: null,
        documentComposition: null,
        documentAnchor: null,
        compileError: null
      }))
      return { status: 'applied' }
    } catch (error) {
      return {
        status: 'failed',
        detail: error instanceof Error ? error.message : String(error)
      }
    }
  }, [api, editorStateRef, hasActiveSourceLens, setEditorState, sourceRepository])

  return { previewBoxes, previewNode, moveNode }
}

function canPreviewDocumentNode(
  state: EditorState,
  range: SourceRange,
  hasActiveSourceLens: () => boolean
): boolean {
  return (
    state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === state.workspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === state.workspace.renderGeneration &&
    !state.sourceLensPreview &&
    !state.documentComposition &&
    !state.documentAnchor &&
    !hasActiveSourceLens() &&
    canDocumentInteractWithSourceRange(state, range)
  )
}

function hasTransientSourceEditing(
  state: EditorState,
  repository: MonacoWorkspaceSourceRepository,
  hasActiveSourceLens: () => boolean
): boolean {
  return Boolean(
    hasActiveSourceLens() ||
    state.sourceLensPreview ||
    state.documentComposition ||
    state.documentAnchor ||
    repository.hasActiveComposition()
  )
}

function applyDocumentNodeMovePlan(source: string, plan: SourceCommandPlan): string | null {
  if (
    !Number.isInteger(plan.selectionStartOffset) ||
    !Number.isInteger(plan.selectionEndOffset)
  ) return null
  let nextSource = source
  let nextEditBoundary = source.length
  for (const edit of [...plan.edits].sort((left, right) => right.startOffset - left.startOffset)) {
    if (
      !Number.isInteger(edit.startOffset) ||
      !Number.isInteger(edit.endOffset) ||
      edit.startOffset < 0 ||
      edit.endOffset < edit.startOffset ||
      edit.endOffset > nextEditBoundary
    ) return null
    nextSource =
      nextSource.slice(0, edit.startOffset) +
      edit.replacement +
      nextSource.slice(edit.endOffset)
    nextEditBoundary = edit.startOffset
  }
  if (
    plan.selectionStartOffset < 0 ||
    plan.selectionEndOffset < plan.selectionStartOffset ||
    plan.selectionEndOffset > nextSource.length
  ) return null
  return nextSource
}
