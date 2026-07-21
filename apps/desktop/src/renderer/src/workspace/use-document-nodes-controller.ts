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
  createSourceSelectionForRange,
  type EditorState
} from '../editor/state'
import { applyDocumentPlaceholderAnchorRange } from '../editor/state/document-targets'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'

type DocumentNodesControllerApi = Pick<
  TylinaApi['documentIntelligence'],
  | 'documentTargetForSourceOffset'
  | 'prepareDocumentNodeMove'
  | 'prepareSourceCommand'
  | 'renderedSelectionBoxesForSourceRange'
>

export interface DocumentNodeMoveRequest {
  filePath: string
  sourceRevision: number
  range: SourceRange
  nodeId: string
  targetId: string
  position: DocumentNodeMovePosition
}

export interface DocumentNodeInsertRequest {
  filePath: string
  sourceRevision: number
  range: SourceRange
}

export type DocumentNodeMoveOutcome =
  | { status: 'applied' }
  | { status: 'noop' }
  | { status: 'stale' }
  | { status: 'blocked' }
  | { status: 'failed'; detail: string }

interface PendingNodeQuickInsert {
  rootPath: string
  sourceRevision: number
  filePath: string
  offset: number
}

export function useDocumentNodesController({
  api,
  hasActiveSourceLens,
  editorState,
  editorStateRef,
  setEditorState,
  sourceRepository,
  requestDocumentFocus,
  requestQuickInsert
}: {
  api: DocumentNodesControllerApi | undefined
  hasActiveSourceLens: () => boolean
  editorState: EditorState
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  requestDocumentFocus(): void
  requestQuickInsert(): void
}): {
  selectedDocumentSourceRange: SourceRange | null
  previewBoxes: RenderedSelectionBox[]
  previewNode: (range: SourceRange | null) => void
  moveNode: (request: DocumentNodeMoveRequest) => Promise<DocumentNodeMoveOutcome>
  insertNodeBelow: (request: DocumentNodeInsertRequest) => Promise<DocumentNodeMoveOutcome>
} {
  const [previewBoxes, setPreviewBoxes] = useState<RenderedSelectionBox[]>([])
  const previewRequestIdRef = useRef(0)
  const pendingQuickInsertRef = useRef<PendingNodeQuickInsert | null>(null)
  const sourceLensActive = hasActiveSourceLens()

  const previewNode = useCallback((range: SourceRange | null): void => {
    const requestId = ++previewRequestIdRef.current
    setPreviewBoxes([])
    const state = editorStateRef.current
    if (!range || !api || !canPreviewDocumentNode(state, range, sourceLensActive)) return
    const workspace = state.workspace
    void api.documentTargetForSourceOffset({
      workspace,
      filePath: range.filePath,
      offset: range.start.offset,
      context: {
        selectedStartOffset: range.start.offset,
        selectedEndOffset: range.end.offset,
        originStartOffset: range.start.offset,
        originEndOffset: range.end.offset,
        direction: 'right',
        intent: 'select'
      }
    }).then((target) => {
      if (!target || target.kind === 'invisibleSource') return []
      const previewRange = target.kind === 'text' ? range : target.range
      return api.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: previewRange.filePath,
        startOffset: previewRange.start.offset,
        endOffset: previewRange.end.offset
      })
    }).then((boxes) => {
      const current = editorStateRef.current
      if (
        previewRequestIdRef.current !== requestId ||
        current.workspace.rootPath !== workspace.rootPath ||
        current.workspace.sourceRevision !== workspace.sourceRevision ||
        current.workspace.renderGeneration !== workspace.renderGeneration ||
        !canPreviewDocumentNode(current, range, sourceLensActive)
      ) return
      setPreviewBoxes(boxes)
    }).catch(() => {
      if (previewRequestIdRef.current === requestId) setPreviewBoxes([])
    })
  }, [api, editorStateRef, sourceLensActive])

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
    editorState.documentAnchor,
    sourceLensActive
  ])

  useEffect(() => {
    const pending = pendingQuickInsertRef.current
    if (!pending) return
    const range = editorState.selectedSourceRange
    if (
      editorState.activeEditingSurface !== 'document' ||
      editorState.workspace.rootPath !== pending.rootPath
    ) {
      pendingQuickInsertRef.current = null
      return
    }
    if (
      editorState.workspace.sourceRevision !== pending.sourceRevision ||
      !range ||
      range.filePath !== pending.filePath ||
      range.start.offset !== pending.offset ||
      range.end.offset !== pending.offset
    ) {
      if (editorState.workspace.sourceRevision >= pending.sourceRevision) {
        pendingQuickInsertRef.current = null
      }
      return
    }
    if (editorState.compileStatus === 'failed') {
      pendingQuickInsertRef.current = null
      return
    }
    if (editorState.selectedRenderedPositions.length === 0) return
    pendingQuickInsertRef.current = null
    requestQuickInsert()
  }, [
    editorState.activeEditingSurface,
    editorState.compileStatus,
    editorState.selectedRenderedPositions.length,
    editorState.selectedSourceRange,
    editorState.workspace.rootPath,
    editorState.workspace.sourceRevision,
    requestQuickInsert
  ])

  const moveNode = useCallback(async (
    request: DocumentNodeMoveRequest
  ): Promise<DocumentNodeMoveOutcome> => {
    if (!api) return { status: 'failed', detail: 'Tinymist is not ready' }
    const state = editorStateRef.current
    if (state.workspace.sourceRevision !== request.sourceRevision) return { status: 'stale' }
    const repository = sourceRepository()
    if (hasTransientSourceEditing(state, repository, hasActiveSourceLens)) {
      return { status: 'blocked' }
    }
    const snapshot = repository.getSnapshot()
    if (snapshot.revision !== request.sourceRevision) return { status: 'stale' }
    const file = snapshot.files.get(request.filePath)
    if (!file) return { status: 'stale' }
    const beforeSelection = createSourceSelectionForRange({
      source: file.text.getText(),
      mainFilePath: request.filePath,
      selectedSourceRange: request.range
    })
    if (!beforeSelection) return { status: 'stale' }
    const workspace = projectWorkspaceSourceSnapshot(state, snapshot).workspace

    try {
      const plan = await api.prepareDocumentNodeMove({
        workspace,
        filePath: request.filePath,
        nodeId: request.nodeId,
        targetId: request.targetId,
        position: request.position
      })
      if (!plan) return { status: 'noop' }
      const current = editorStateRef.current
      if (sourceRepository() !== repository) return { status: 'stale' }
      const currentSnapshot = repository.getSnapshot()
      const currentFile = currentSnapshot.files.get(request.filePath)
      if (
        currentSnapshot.id !== snapshot.id ||
        currentSnapshot.revision !== snapshot.revision ||
        currentFile?.version !== file.version ||
        hasTransientSourceEditing(current, repository, hasActiveSourceLens)
      ) return { status: 'stale' }

      const nextSource = applyDocumentNodePlan(file.text.getText(), plan)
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
          beforeSelections: [{
            anchor: beforeSelection.start,
            head: beforeSelection.end
          }],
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

  const insertNodeBelow = useCallback(async (
    request: DocumentNodeInsertRequest
  ): Promise<DocumentNodeMoveOutcome> => {
    if (!api) return { status: 'failed', detail: 'Tinymist is not ready' }
    const state = editorStateRef.current
    if (state.workspace.sourceRevision !== request.sourceRevision) return { status: 'stale' }
    const repository = sourceRepository()
    if (hasTransientSourceEditing(state, repository, hasActiveSourceLens)) {
      return { status: 'blocked' }
    }
    const snapshot = repository.getSnapshot()
    if (snapshot.revision !== request.sourceRevision) return { status: 'stale' }
    const file = snapshot.files.get(request.filePath)
    if (!file) return { status: 'stale' }
    const source = file.text.getText()
    const selection = createSourceSelectionForRange({
      source,
      mainFilePath: request.filePath,
      selectedSourceRange: request.range
    })
    if (!selection || selection.start === selection.end) return { status: 'stale' }

    try {
      const plan = await api.prepareSourceCommand({
        source,
        startOffset: selection.start,
        endOffset: selection.end,
        command: 'insertParagraphBelow'
      })
      if (!plan) return { status: 'noop' }
      const current = editorStateRef.current
      if (sourceRepository() !== repository) return { status: 'stale' }
      const currentSnapshot = repository.getSnapshot()
      const currentFile = currentSnapshot.files.get(request.filePath)
      if (
        currentSnapshot.id !== snapshot.id ||
        currentSnapshot.revision !== snapshot.revision ||
        currentFile?.version !== file.version ||
        hasTransientSourceEditing(current, repository, hasActiveSourceLens)
      ) return { status: 'stale' }

      const nextSource = applyDocumentNodePlan(source, plan)
      if (nextSource === null) {
        return { status: 'failed', detail: 'Tinymist returned an invalid node insertion' }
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
        label: 'Insert document node',
        code: 'tylina.documentNodes.insertBelow',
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

      const returnToDocument =
        current.activeEditingSurface === 'document' &&
        canDocumentInteractWithSourceRange(current, request.range)
      if (returnToDocument) {
        pendingQuickInsertRef.current = {
          rootPath: current.workspace.rootPath,
          sourceRevision: result.snapshot.revision,
          filePath: request.filePath,
          offset: plan.selectionStartOffset
        }
      }
      previewRequestIdRef.current += 1
      setPreviewBoxes([])
      setEditorState((latest) => {
        const selected = applySelectedSourceRange(
          projectWorkspaceSourceSnapshot(latest, result.snapshot),
          selectedSourceRange
        )
        const next = {
          ...selected,
          sourceLensPreview: null,
          documentComposition: null,
          documentAnchor: null,
          compileError: null
        }
        return returnToDocument
          ? applyDocumentPlaceholderAnchorRange(next, selectedSourceRange)
          : next
      })
      if (returnToDocument) requestDocumentFocus()
      return { status: 'applied' }
    } catch (error) {
      return {
        status: 'failed',
        detail: error instanceof Error ? error.message : String(error)
      }
    }
  }, [
    api,
    editorStateRef,
    hasActiveSourceLens,
    requestDocumentFocus,
    setEditorState,
    sourceRepository
  ])

  return {
    selectedDocumentSourceRange: editorState.activeEditingSurface === 'document'
      ? editorState.selectedSourceRange
      : null,
    previewBoxes,
    previewNode,
    moveNode,
    insertNodeBelow
  }
}

function canPreviewDocumentNode(
  state: EditorState,
  range: SourceRange,
  sourceLensActive: boolean
): boolean {
  return (
    state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === state.workspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === state.workspace.renderGeneration &&
    !state.sourceLensPreview &&
    !state.documentComposition &&
    !state.documentAnchor &&
    !sourceLensActive &&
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

function applyDocumentNodePlan(source: string, plan: SourceCommandPlan): string | null {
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
