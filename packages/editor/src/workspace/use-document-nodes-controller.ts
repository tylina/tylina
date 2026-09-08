import { useCallback, useEffect, useRef } from 'react'
import type { Dispatch, RefObject, SetStateAction } from 'react'
import type {
  DocumentNodeMovePosition,
  SourceCommandPlan,
  SourceRange
} from '@tylina/document-intelligence'

import type {
  RenderedSelectionBox,
  TylinaApi
} from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentNodeDragPreview,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  cancelDocumentNodeDragPreview,
  canDocumentInteractWithSourceRange,
  createSourceRangeForSelection,
  createSourceSelectionForRange,
  type EditorState
} from '../editor/state'
import { applyDocumentPlaceholderAnchorRange } from '../editor/state/document-targets'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import type { QuickInsertInvocation } from '../quick-insert/model'
import type { SourceLensDraft } from '../source-lens/model'
import {
  canPreviewDocumentNode,
  useDocumentNodeHoverPreview
} from './use-document-node-hover-preview'
import {
  validateDocumentSourceCommandCandidate
} from '../editor/source-repository/document-source-candidate'
import { hasTransientDocumentNodeEditing } from './document-node-action-state'
import {
  type DocumentNodeHierarchyRequest,
  useDocumentNodeHierarchyController
} from './use-document-node-hierarchy-controller'

type DocumentNodesControllerApi = Pick<
  TylinaApi['documentIntelligence'],
  | 'documentTargetForSourceOffset'
  | 'prepareDocumentNodeDuplicate'
  | 'prepareDocumentNodeHierarchyChange'
  | 'prepareDocumentNodeMove'
  | 'prepareSourceCommand'
  | 'renderedSelectionBoxesForSourceRange'
  | 'validateWorkspace'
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

export interface DocumentNodeDuplicateRequest extends DocumentNodeInsertRequest {
  nodeId: string
}

export type DocumentNodeLensRequest = DocumentNodeInsertRequest

export type DocumentNodeLensOutcome =
  | { status: 'opened' }
  | { status: 'unavailable' }
  | { status: 'stale' }
  | { status: 'blocked' }
  | { status: 'failed'; detail: string }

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

interface PreparedDocumentNodeMove {
  key: string
  request: DocumentNodeMoveRequest
  repository: MonacoWorkspaceSourceRepository
  snapshotId: string
  snapshotRevision: number
  fileVersion: number
  source: string
  beforeSelection: { start: number; end: number }
  plan: SourceCommandPlan
  nextSource: string
  selectedSourceRange: SourceRange
}

type PreparedDocumentNodeMoveResult =
  | { status: 'prepared'; move: PreparedDocumentNodeMove }
  | Exclude<DocumentNodeMoveOutcome, { status: 'applied' }>

interface PendingNodeMovePreview {
  requestId: number
  sessionId: number
  key: string
  request: DocumentNodeMoveRequest
  promise: Promise<PreparedDocumentNodeMoveResult>
  resolve: (result: PreparedDocumentNodeMoveResult) => void
}

export function useDocumentNodesController({
  api,
  hasActiveSourceLens,
  editorState,
  editorStateRef,
  setEditorState,
  sourceRepository,
  requestDocumentFocus,
  requestQuickInsert,
  openSourceLensDraft
}: {
  api: DocumentNodesControllerApi | undefined
  hasActiveSourceLens: () => boolean
  editorState: EditorState
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceRepository(): MonacoWorkspaceSourceRepository
  requestDocumentFocus(): void
  requestQuickInsert(invocation: QuickInsertInvocation): void
  openSourceLensDraft(draft: SourceLensDraft): void
}): {
  selectedDocumentSourceRange: SourceRange | null
  previewBoxes: RenderedSelectionBox[]
  previewNode: (range: SourceRange | null) => void
  previewNodeMove: (request: DocumentNodeMoveRequest) => Promise<void>
  cancelNodeMovePreview: () => void
  openNodeInLens: (request: DocumentNodeLensRequest) => Promise<DocumentNodeLensOutcome>
  moveNode: (request: DocumentNodeMoveRequest) => Promise<DocumentNodeMoveOutcome>
  changeNodeHierarchy: (
    request: DocumentNodeHierarchyRequest
  ) => Promise<DocumentNodeMoveOutcome>
  duplicateNodeBelow: (
    request: DocumentNodeDuplicateRequest
  ) => Promise<DocumentNodeMoveOutcome>
  insertNodeBelow: (request: DocumentNodeInsertRequest) => Promise<DocumentNodeMoveOutcome>
} {
  const pendingQuickInsertRef = useRef<PendingNodeQuickInsert | null>(null)
  const nodeMovePreviewRequestIdRef = useRef(0)
  const nodeMovePreviewSessionCounterRef = useRef(0)
  const nodeMovePreviewSessionRef = useRef<number | null>(null)
  const pendingNodeMovePreviewRef = useRef<PendingNodeMovePreview | null>(null)
  const activeNodeMovePreviewRef = useRef<PendingNodeMovePreview | null>(null)
  const preparedNodeMoveRef = useRef<PreparedDocumentNodeMove | null>(null)
  const nodeMovePlanPromisesRef = useRef(new Map<
    string,
    Promise<PreparedDocumentNodeMoveResult>
  >())
  const { previewBoxes, previewNode } = useDocumentNodeHoverPreview({
    api,
    editorState,
    editorStateRef,
    hasActiveSourceLens
  })
  const clearNodePreview = useCallback(() => previewNode(null), [previewNode])
  const changeNodeHierarchy = useDocumentNodeHierarchyController({
    api,
    editorStateRef,
    setEditorState,
    sourceRepository,
    hasActiveSourceLens,
    requestDocumentFocus,
    clearNodePreview
  })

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
    requestQuickInsert('blank-line')
  }, [
    editorState.activeEditingSurface,
    editorState.compileStatus,
    editorState.selectedRenderedPositions.length,
    editorState.selectedSourceRange,
    editorState.workspace.rootPath,
    editorState.workspace.sourceRevision,
    requestQuickInsert
  ])

  const resetNodeMovePreviewRefs = useCallback((): number | null => {
    nodeMovePreviewRequestIdRef.current += 1
    const sessionId = nodeMovePreviewSessionRef.current
    nodeMovePreviewSessionRef.current = null
    preparedNodeMoveRef.current = null
    const pending = pendingNodeMovePreviewRef.current
    pendingNodeMovePreviewRef.current = null
    if (pending) {
      pending.resolve({ status: 'stale' })
      if (nodeMovePlanPromisesRef.current.get(pending.key) === pending.promise) {
        nodeMovePlanPromisesRef.current.delete(pending.key)
      }
    }
    const active = activeNodeMovePreviewRef.current
    if (active && nodeMovePlanPromisesRef.current.get(active.key) === active.promise) {
      nodeMovePlanPromisesRef.current.delete(active.key)
    }
    return sessionId
  }, [])

  const cancelNodeMovePreview = useCallback((): void => {
    const sessionId = resetNodeMovePreviewRefs()
    if (sessionId === null) return
    setEditorState((current) => cancelDocumentNodeDragPreview(current, sessionId))
  }, [resetNodeMovePreviewRefs, setEditorState])

  useEffect(() => {
    if (
      editorState.documentNodeDragPreview &&
      editorState.documentNodeDragPreview.sourceRevision !== editorState.workspace.sourceRevision
    ) resetNodeMovePreviewRefs()
  }, [
    editorState.documentNodeDragPreview,
    editorState.workspace.sourceRevision,
    resetNodeMovePreviewRefs
  ])

  useEffect(() => () => {
    resetNodeMovePreviewRefs()
  }, [resetNodeMovePreviewRefs])

  const prepareNodeMove = useCallback(async (
    request: DocumentNodeMoveRequest,
    allowedPreviewSessionId: number | null
  ): Promise<PreparedDocumentNodeMoveResult> => {
    if (!api) return { status: 'failed', detail: 'Tinymist is not ready' }
    const key = createDocumentNodeMoveKey(request)
    const state = editorStateRef.current
    if (state.workspace.sourceRevision !== request.sourceRevision) return { status: 'stale' }
    const repository = sourceRepository()
    if (hasTransientDocumentNodeEditing(
      state,
      repository,
      hasActiveSourceLens,
      allowedPreviewSessionId
    )) return { status: 'blocked' }
    const snapshot = repository.getSnapshot()
    if (snapshot.sourceRevision !== request.sourceRevision) return { status: 'stale' }
    const file = snapshot.files.get(request.filePath)
    if (!file) return { status: 'stale' }
    const source = file.text.getText()
    const beforeSelection = createSourceSelectionForRange({
      source,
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
        hasTransientDocumentNodeEditing(
          current,
          repository,
          hasActiveSourceLens,
          allowedPreviewSessionId
        )
      ) return { status: 'stale' }
      const candidate = await validateDocumentSourceCommandCandidate({
        provider: api,
        workspace,
        filePath: request.filePath,
        expectedSource: source,
        plan
      })
      if (!candidate) {
        return { status: 'failed', detail: 'Tinymist returned an invalid node move' }
      }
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
          hasActiveSourceLens,
          allowedPreviewSessionId
        )
      ) return { status: 'stale' }
      const nextSource = candidate.source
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
      return {
        status: 'prepared',
        move: {
          key,
          request,
          repository,
          snapshotId: snapshot.id,
          snapshotRevision: snapshot.revision,
          fileVersion: file.version,
          source,
          beforeSelection,
          plan,
          nextSource,
          selectedSourceRange
        }
      }
    } catch (error) {
      return {
        status: 'failed',
        detail: error instanceof Error ? error.message : String(error)
      }
    }
  }, [api, editorStateRef, hasActiveSourceLens, sourceRepository])

  const drainNodeMovePreviewQueue = useCallback(async (): Promise<void> => {
    if (activeNodeMovePreviewRef.current) return
    let pending = pendingNodeMovePreviewRef.current
    while (pending) {
      const candidate = pending
      pendingNodeMovePreviewRef.current = null
      activeNodeMovePreviewRef.current = candidate
      const result = await prepareNodeMove(candidate.request, candidate.sessionId)
      activeNodeMovePreviewRef.current = null
      if (
        nodeMovePreviewRequestIdRef.current === candidate.requestId &&
        nodeMovePreviewSessionRef.current === candidate.sessionId
      ) {
        if (result.status === 'prepared') {
          preparedNodeMoveRef.current = result.move
          setEditorState((current) => applyDocumentNodeDragPreview(current, {
            sessionId: candidate.sessionId,
            filePath: result.move.request.filePath,
            sourceRevision: result.move.request.sourceRevision,
            draftSource: result.move.nextSource,
            selectedSourceRange: result.move.selectedSourceRange
          }))
        } else {
          preparedNodeMoveRef.current = null
          nodeMovePreviewSessionRef.current = null
          setEditorState((current) => cancelDocumentNodeDragPreview(
            current,
            candidate.sessionId
          ))
        }
      }
      candidate.resolve(result)
      if (nodeMovePlanPromisesRef.current.get(candidate.key) === candidate.promise) {
        nodeMovePlanPromisesRef.current.delete(candidate.key)
      }
      pending = pendingNodeMovePreviewRef.current
    }
  }, [prepareNodeMove, setEditorState])

  const previewNodeMove = useCallback((
    request: DocumentNodeMoveRequest
  ): Promise<void> => {
    const key = createDocumentNodeMoveKey(request)
    const discardPending = (): void => {
      const pending = pendingNodeMovePreviewRef.current
      pendingNodeMovePreviewRef.current = null
      if (!pending) return
      pending.resolve({ status: 'stale' })
      if (nodeMovePlanPromisesRef.current.get(pending.key) === pending.promise) {
        nodeMovePlanPromisesRef.current.delete(pending.key)
      }
    }
    if (preparedNodeMoveRef.current?.key === key) {
      discardPending()
      nodeMovePreviewRequestIdRef.current += 1
      return Promise.resolve()
    }
    const active = activeNodeMovePreviewRef.current
    if (active?.key === key) {
      discardPending()
      nodeMovePreviewRequestIdRef.current = active.requestId
      return active.promise.then(() => undefined)
    }
    const pendingForKey = pendingNodeMovePreviewRef.current
    if (pendingForKey?.key === key) return pendingForKey.promise.then(() => undefined)
    const sessionId = nodeMovePreviewSessionRef.current ??
      ++nodeMovePreviewSessionCounterRef.current
    nodeMovePreviewSessionRef.current = sessionId
    discardPending()
    let resolvePlan: (result: PreparedDocumentNodeMoveResult) => void = () => undefined
    const promise = new Promise<PreparedDocumentNodeMoveResult>((resolve) => {
      resolvePlan = resolve
    })
    const pending: PendingNodeMovePreview = {
      requestId: ++nodeMovePreviewRequestIdRef.current,
      sessionId,
      key,
      request,
      promise,
      resolve: resolvePlan
    }
    pendingNodeMovePreviewRef.current = pending
    nodeMovePlanPromisesRef.current.set(key, promise)
    void drainNodeMovePreviewQueue()
    return promise.then(() => undefined)
  }, [drainNodeMovePreviewQueue])

  const moveNode = useCallback(async (
    request: DocumentNodeMoveRequest
  ): Promise<DocumentNodeMoveOutcome> => {
    const key = createDocumentNodeMoveKey(request)
    const cached = preparedNodeMoveRef.current?.key === key
      ? preparedNodeMoveRef.current
      : null
    const pendingPlan = nodeMovePlanPromisesRef.current.get(key)
    const preparedResult = cached
      ? { status: 'prepared' as const, move: cached }
      : pendingPlan
        ? await pendingPlan
        : await prepareNodeMove(request, null)
    if (preparedResult.status !== 'prepared') {
      cancelNodeMovePreview()
      return preparedResult
    }

    const prepared = preparedResult.move
    const repository = prepared.repository
    const current = editorStateRef.current
    const currentSnapshot = repository.getSnapshot()
    const currentFile = currentSnapshot.files.get(request.filePath)
    const allowedSessionId = current.documentNodeDragPreview?.sessionId ?? null
    if (
      sourceRepository() !== repository ||
      currentSnapshot.id !== prepared.snapshotId ||
      currentSnapshot.revision !== prepared.snapshotRevision ||
      currentFile?.version !== prepared.fileVersion ||
      currentFile.text.getText() !== prepared.source ||
      hasTransientDocumentNodeEditing(
        current,
        repository,
        hasActiveSourceLens,
        allowedSessionId
      )
    ) {
      cancelNodeMovePreview()
      return { status: 'stale' }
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
          anchor: prepared.beforeSelection.start,
          head: prepared.beforeSelection.end
        }],
        afterSelections: [{
          anchor: prepared.plan.selectionStartOffset,
          head: prepared.plan.selectionEndOffset
        }],
        edits: prepared.plan.edits.map((edit) => ({
          start: edit.startOffset,
          end: edit.endOffset,
          insert: edit.replacement
        }))
      }]
    })
    if (result.status !== 'applied') {
      cancelNodeMovePreview()
      if (result.status === 'invalid') {
        return { status: 'failed', detail: result.reason }
      }
      return { status: result.status }
    }

    const returnToDocument =
      current.activeEditingSurface === 'document' &&
      canDocumentInteractWithSourceRange(current, request.range)
    resetNodeMovePreviewRefs()
    previewNode(null)
    setEditorState((latest) => ({
      ...applySelectedSourceRange(
        projectWorkspaceSourceSnapshot(latest, result.snapshot),
        prepared.selectedSourceRange
      ),
      sourceLensPreview: null,
      documentNodeDragPreview: null,
      documentComposition: null,
      documentAnchor: null,
      compileStatus: latest.preview.kind === 'loading'
        ? 'first-render-pending'
        : 'compiling',
      compileError: null
    }))
    if (returnToDocument) requestDocumentFocus()
    return { status: 'applied' }
  }, [
    cancelNodeMovePreview,
    editorStateRef,
    hasActiveSourceLens,
    prepareNodeMove,
    previewNode,
    requestDocumentFocus,
    resetNodeMovePreviewRefs,
    setEditorState,
    sourceRepository
  ])

  const openNodeInLens = useCallback(async (
    request: DocumentNodeLensRequest
  ): Promise<DocumentNodeLensOutcome> => {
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
    const selection = createSourceSelectionForRange({
      source,
      mainFilePath: request.filePath,
      selectedSourceRange: request.range
    })
    if (!selection || selection.start === selection.end) return { status: 'stale' }
    if (!canPreviewDocumentNode(state, request.range, false)) return { status: 'unavailable' }
    const workspace = projectWorkspaceSourceSnapshot(state, snapshot).workspace

    try {
      const target = await api.documentTargetForSourceOffset({
        workspace,
        filePath: request.filePath,
        offset: request.range.start.offset,
        context: {
          selectedStartOffset: request.range.start.offset,
          selectedEndOffset: request.range.end.offset,
          originStartOffset: request.range.start.offset,
          originEndOffset: request.range.end.offset,
          direction: 'right',
          intent: 'select'
        }
      })
      if (!target || target.kind === 'invisibleSource') return { status: 'unavailable' }
      const anchorRange = target.kind === 'text' ? request.range : target.range
      const boxes = await api.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: anchorRange.filePath,
        startOffset: anchorRange.start.offset,
        endOffset: anchorRange.end.offset
      })
      if (boxes.length === 0) return { status: 'unavailable' }

      const current = editorStateRef.current
      const currentSnapshot = repository.getSnapshot()
      if (
        sourceRepository() !== repository ||
        currentSnapshot.id !== snapshot.id ||
        currentSnapshot.revision !== snapshot.revision ||
        current.workspace.rootPath !== workspace.rootPath ||
        current.workspace.sourceRevision !== workspace.sourceRevision ||
        current.workspace.renderGeneration !== workspace.renderGeneration ||
        hasTransientDocumentNodeEditing(current, repository, hasActiveSourceLens)
      ) return { status: 'stale' }

      const draft: SourceLensDraft = {
        range: request.range,
        value: source.slice(selection.start, selection.end),
        originalValue: source.slice(selection.start, selection.end),
        anchorBoxes: boxes.map((box) => ({ ...box })),
        sourceRevision: request.sourceRevision,
        languageVersion: 1
      }
      previewNode(null)
      setEditorState((latest) => {
        if (
          latest.workspace.rootPath !== workspace.rootPath ||
          latest.workspace.sourceRevision !== workspace.sourceRevision ||
          latest.workspace.renderGeneration !== workspace.renderGeneration
        ) return latest
        const selected = applySelectedRenderedSelectionBoxes(
          applySelectedSourceRange(latest, request.range),
          boxes
        )
        return {
          ...selected,
          mode: selected.mode === 'source' ? 'split' : selected.mode,
          activeEditingSurface: 'document'
        }
      })
      openSourceLensDraft(draft)
      return { status: 'opened' }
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
    openSourceLensDraft,
    previewNode,
    setEditorState,
    sourceRepository
  ])

  const insertNodeBelow = useCallback(async (
    request: DocumentNodeInsertRequest
  ): Promise<DocumentNodeMoveOutcome> => {
    if (!api) return { status: 'failed', detail: 'Tinymist is not ready' }
    const state = editorStateRef.current
    if (state.workspace.sourceRevision !== request.sourceRevision) return { status: 'stale' }
    const repository = sourceRepository()
    if (hasTransientDocumentNodeEditing(state, repository, hasActiveSourceLens)) {
      return { status: 'blocked' }
    }
    const snapshot = repository.getSnapshot()
    if (snapshot.sourceRevision !== request.sourceRevision) return { status: 'stale' }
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
        return { status: 'failed', detail: 'Tinymist returned an invalid node insertion' }
      }
      const nextSource = candidate.source
      const validated = editorStateRef.current
      const validatedSnapshot = repository.getSnapshot()
      if (
        sourceRepository() !== repository ||
        validatedSnapshot.id !== snapshot.id ||
        validatedSnapshot.revision !== snapshot.revision ||
        validatedSnapshot.files.get(request.filePath)?.version !== file.version ||
        hasTransientDocumentNodeEditing(validated, repository, hasActiveSourceLens)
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
          sourceRevision: result.snapshot.sourceRevision,
          filePath: request.filePath,
          offset: plan.selectionStartOffset
        }
      }
      previewNode(null)
      setEditorState((latest) => {
        const selected = applySelectedSourceRange(
          projectWorkspaceSourceSnapshot(latest, result.snapshot),
          selectedSourceRange
        )
        const next = {
          ...selected,
          sourceLensPreview: null,
          documentNodeDragPreview: null,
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
    previewNode,
    requestDocumentFocus,
    setEditorState,
    sourceRepository
  ])

  const duplicateNodeBelow = useCallback(async (
    request: DocumentNodeDuplicateRequest
  ): Promise<DocumentNodeMoveOutcome> => {
    if (!api) return { status: 'failed', detail: 'Tinymist is not ready' }
    const state = editorStateRef.current
    if (state.workspace.sourceRevision !== request.sourceRevision) return { status: 'stale' }
    const repository = sourceRepository()
    if (hasTransientDocumentNodeEditing(state, repository, hasActiveSourceLens)) {
      return { status: 'blocked' }
    }
    const snapshot = repository.getSnapshot()
    if (snapshot.sourceRevision !== request.sourceRevision) return { status: 'stale' }
    const file = snapshot.files.get(request.filePath)
    if (!file) return { status: 'stale' }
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
      const plan = await api.prepareDocumentNodeDuplicate({
        workspace: projectWorkspaceSourceSnapshot(state, snapshot).workspace,
        filePath: request.filePath,
        nodeId: request.nodeId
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
        return { status: 'failed', detail: 'Tinymist returned an invalid node duplicate' }
      }
      const nextSource = candidate.source
      const validated = editorStateRef.current
      const validatedSnapshot = repository.getSnapshot()
      if (
        sourceRepository() !== repository ||
        validatedSnapshot.id !== snapshot.id ||
        validatedSnapshot.revision !== snapshot.revision ||
        validatedSnapshot.files.get(request.filePath)?.version !== file.version ||
        hasTransientDocumentNodeEditing(validated, repository, hasActiveSourceLens)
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
        label: 'Duplicate document node',
        code: 'tylina.documentNodes.duplicateBelow',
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
      if (result.status === 'invalid') {
        return { status: 'failed', detail: result.reason }
      }

      previewNode(null)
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
    editorStateRef,
    hasActiveSourceLens,
    previewNode,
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
    previewNodeMove,
    cancelNodeMovePreview,
    openNodeInLens,
    moveNode,
    changeNodeHierarchy,
    duplicateNodeBelow,
    insertNodeBelow
  }
}

function createDocumentNodeMoveKey(request: DocumentNodeMoveRequest): string {
  return JSON.stringify([
    request.filePath,
    request.sourceRevision,
    request.range.start.offset,
    request.range.end.offset,
    request.nodeId,
    request.targetId,
    request.position
  ])
}
