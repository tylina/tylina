import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction
} from 'react'
import type { DocumentTarget, SourceRange } from '@tylina/document-intelligence'

import type {
  KeyboardShortcutEvent,
  KeyboardShortcutPlatform
} from '../document/keyboard-shortcuts'
import {
  applyDocumentTargetMoveIntent,
  applySourceLensPreviewDraft,
  cancelSourceLensPreviewDraft,
  type DocumentArrowDirection,
  type DocumentMoveGranularity,
  type EditorState
} from '../editor/state'
import {
  canCommitSourceLensDraftValue,
  createClosedSourceLensCommitTarget,
  createDocumentTargetSourceLensDraft,
  createLabelTriggerSourceLensDraft,
  createSourceLensFinishDisposition,
  createSourceLensDraftEditRange,
  createSourceLensDraftReplacement,
  createUnplannedSourceLensDraftReplacement,
  hasSourceLensPreviewDraftForValue,
  hasSuccessfulSourceLensPreviewDraftForValue,
  insertQueuedSourceLensDraftText,
  matchesClosedSourceLensCommitTarget,
  shouldExitClosedSourceLensTarget,
  shouldUseDocumentTargetSourceLensExitMove,
  sourceLensDraftRequiresEditPlan,
  type ClosedSourceLensCommitTarget,
  type SourceLensHistoryRequest,
  type SourceLensDraft
} from './model'
import {
  createEmptyDocumentStartSourceRange,
  createLanguageVersionedSourceLensDraft,
  createSourceLensLanguageContextForDraft,
  createSourceLensTriggerDraftForKey,
  isSameSourceRange,
  isSourceLensExitAtSourceEnd,
  requireSourceLensSessionId,
  restoreSourceLensAnchorSelection,
  type PendingAnchoredSourceLensTrigger,
  type PendingAnchoredSourceLensTriggerKey
} from './app-bridge'
import type { MonacoWorkspaceSourceRepository } from '../editor/source-repository/monaco-workspace-source-repository'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import { createSourceSelectionForRange } from '../editor/source-pane'
import { createCollapsedSourceRange } from '../editor/source-text'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type {
  SourceEditSurfaceRequest,
  SourceEditSurfaceResolver
} from '../editor/source-edit-surface'
import {
  isInlineFunctionArgumentDraft,
  transformInlineFunctionArgumentOwner,
  transformInlineFunctionArgumentReturnTarget
} from './inline-function-argument'
import {
  resolveDocumentSelectionActivation,
  type DocumentSelectionActivationRequest
} from './document-selection-activation'
import {
  applyPendingSourceLensInputToDraft,
  createPendingSourceLensInputController,
  createPendingSourceLensInput,
} from './pending-anchored-input'
import {
  createPendingSourceLensActionQueue,
  schedulePendingSourceLensActions,
  type PendingSourceLensAction
} from './pending-action-queue'
import { useSourceLensEditPlanner } from './use-source-lens-edit-planner'

export type SourceLensExitTargetResolver = (
  direction: DocumentArrowDirection,
  granularity?: DocumentMoveGranularity,
  onSettled?: () => void
) => void

export interface SourceLensController {
  sourceLensDraft: SourceLensDraft | null
  sourceLensDraftRef: MutableRefObject<SourceLensDraft | null>
  documentSelectionActivationPending: boolean
  documentSelectionActivationRequestRef:
    MutableRefObject<DocumentSelectionActivationRequest | null>
  sourceLensFocusReturnRequest: number
  sourceLensHistoryRequest: SourceLensHistoryRequest | null
  sourceLensPendingFinish: boolean
  pendingAnchoredSourceLensTriggerRef: MutableRefObject<PendingAnchoredSourceLensTrigger | null>
  sourceLensLanguageContext: ReturnType<typeof createSourceLensLanguageContextForDraft>
  hasSourceLensPreviewDraft: boolean
  canCommitSourceLensDraft: boolean
  openSourceLensDraft(triggerDraft: SourceLensDraft): void
  openPendingAnchoredSourceLensTrigger(key: PendingAnchoredSourceLensTriggerKey): boolean
  insertQueuedSourceLensText(text: string): boolean
  queuePendingSourceLensAction(action: PendingSourceLensAction): boolean
  handlePendingSourceLensKey(
    event: KeyboardShortcutEvent,
    platform: KeyboardShortcutPlatform
  ): 'prevent-default' | 'allow-native' | null
  readPendingSourceLensSelection(): string | null
  cutPendingSourceLensSelection(): boolean
  openLabelTriggerSourceLens(): boolean
  openDocumentTargetSourceLensDraft(): boolean
  requestDocumentSelectionActivation(range: SourceRange | null): void
  handleOpenSourceLens(): void
  handleChangeSourceLensDraft(value: string): void
  handleCommitSourceLens(exitDirection?: DocumentArrowDirection): void
  handleCancelSourceLens(): void
  handleDismissSourceLens(): void
  requestSourceLensFinish(direction?: DocumentArrowDirection): void
  requestSourceLensHistory(direction: SourceLensHistoryRequest['direction']): void
  handleDocumentFeedbackTarget(currentState: EditorState, target: DocumentTarget | null): boolean
}

export function useSourceLensController({
  editorState,
  editorStateRef,
  setEditorState,
  isDocumentEditingSurfaceActive,
  selectedWorkspaceSourceText,
  resolveDocumentTargetMoveRef,
  documentTargetSourceSurfaceResolverRef,
  insertDocumentText,
  insertDocumentLineBelow,
  sourceRepository,
  documentIntelligence
}: {
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  isDocumentEditingSurfaceActive: boolean
  selectedWorkspaceSourceText: string | null
  resolveDocumentTargetMoveRef: MutableRefObject<SourceLensExitTargetResolver | null>
  documentTargetSourceSurfaceResolverRef: MutableRefObject<
    SourceEditSurfaceResolver | null
  >
  insertDocumentText(text: string): void
  insertDocumentLineBelow(): void
  sourceRepository: () => MonacoWorkspaceSourceRepository
  documentIntelligence: Pick<TylinaApi['documentIntelligence'], 'prepareSourceEdit'> | undefined
}): SourceLensController {
  const [sourceLensDraft, setSourceLensDraft] = useState<SourceLensDraft | null>(null)
  const sourceLensSessionSequenceRef = useRef(0)
  const sourceLensDraftRef = useRef<SourceLensDraft | null>(null)
  sourceLensDraftRef.current = sourceLensDraft
  const [sourceLensFocusReturnRequest, setSourceLensFocusReturnRequest] = useState(0)
  const [sourceLensPendingFinish, setSourceLensPendingFinish] = useState(false)
  const [sourceLensHistoryRequest, setSourceLensHistoryRequest] =
    useState<SourceLensHistoryRequest | null>(null)
  const [
    documentSelectionActivationRequest,
    setDocumentSelectionActivationRequest
  ] = useState<DocumentSelectionActivationRequest | null>(null)
  const documentSelectionActivationRequestRef =
    useRef<DocumentSelectionActivationRequest | null>(null)
  const [pendingAnchoredSourceLensTrigger, setPendingAnchoredSourceLensTrigger] =
    useState<PendingAnchoredSourceLensTrigger | null>(null)
  const pendingAnchoredSourceLensTriggerRef =
    useRef<PendingAnchoredSourceLensTrigger | null>(null)
  pendingAnchoredSourceLensTriggerRef.current = pendingAnchoredSourceLensTrigger
  const pendingSourceLensActions =
    useRef(createPendingSourceLensActionQueue<SourceRange>()).current
  const closedSourceLensCommitTargetRef =
    useRef<ClosedSourceLensCommitTarget | null>(null)
  const sourceLensExitMoveDirectionRef = useRef<DocumentArrowDirection | null>(null)
  const sourceLensExitMoveRequestRef = useRef(0)
  const sourceLensExitLineInsertionRevisionRef = useRef<number | null>(null)
  const [sourceLensExitMoveSequence, setSourceLensExitMoveSequence] = useState(0)
  const sourceLensEditPlanner = useSourceLensEditPlanner({
    documentIntelligence,
    editorStateRef,
    sourceLensDraftRef,
    setEditorState,
    setSourceLensDraft,
    setSourceLensPendingFinish
  })
  const sourceLensLanguageContext = createSourceLensLanguageContextForDraft({
    state: editorState,
    draft: sourceLensDraft
  })
  const hasSourceLensPreviewDraft = hasSourceLensPreviewDraftForValue({
    state: editorState,
    draft: sourceLensDraft
  })
  const hasSuccessfulSourceLensPreviewDraft =
    hasSuccessfulSourceLensPreviewDraftForValue({
      state: editorState,
      draft: sourceLensDraft
    })
  const canCommitSourceLensDraft = canCommitSourceLensDraftValue({
    draft: sourceLensDraft,
    hasSuccessfulPreviewDraft: hasSuccessfulSourceLensPreviewDraft
  })
  const hasFailedSourceLensPreviewDraft =
    hasSourceLensPreviewDraft && editorState.compileStatus === 'failed'
  const pendingSourceLensInput = createPendingSourceLensInputController({
    read: () => pendingAnchoredSourceLensTriggerRef.current,
    update: updatePendingAnchoredSourceLensTrigger,
    cancel: handleCancelSourceLens
  })

  useEffect(() => {
    const request = documentSelectionActivationRequest
    if (!request) {
      return
    }
    const disposition = resolveDocumentSelectionActivation({
      request,
      state: editorState,
      isDocumentEditingSurfaceActive,
      hasSourceLensDraft: sourceLensDraft !== null,
      hasSelectedWorkspaceSourceText: selectedWorkspaceSourceText !== null
    })
    if (disposition === 'wait') {
      return
    }

    updateDocumentSelectionActivationRequest(null)
    if (disposition === 'activate') {
      handleOpenSourceLens()
    }
  }, [
    documentSelectionActivationRequest,
    editorState.activeEditingSurface,
    editorState.compileStatus,
    editorState.documentInvisibleSourceTarget,
    editorState.documentProviderCoarseTarget,
    editorState.mode,
    editorState.selectedRenderedSelectionBoxes,
    editorState.selectedSourceRange,
    editorState.workspace.sourceRevision,
    isDocumentEditingSurfaceActive,
    selectedWorkspaceSourceText,
    sourceLensDraft
  ])

  useEffect(() => {
    if (!sourceLensDraft) {
      return
    }

    if (
      !isDocumentEditingSurfaceActive ||
      editorState.workspace.sourceRevision !== sourceLensDraft.sourceRevision ||
      !isSameSourceRange(
        editorState.selectedSourceRange,
        sourceLensDraft.ownerRange ?? sourceLensDraft.range
      )
    ) {
      setEditorState((currentState) => cancelSourceLensPreviewDraft(currentState))
      sourceLensExitMoveDirectionRef.current = null
      sourceLensEditPlanner.discardPending()
      sourceLensDraftRef.current = null
      setSourceLensDraft(null)
      setSourceLensPendingFinish(false)
    }
  }, [
    editorState.mode,
    editorState.activeEditingSurface,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset,
    sourceLensDraft
  ])

  useEffect(() => {
    if (!sourceLensDraft) {
      if (sourceLensPendingFinish) {
        setSourceLensPendingFinish(false)
      }
      return
    }

    if (!sourceLensPendingFinish) {
      return
    }

    if (canCommitSourceLensDraft) {
      setSourceLensPendingFinish(false)
      handleCommitSourceLens()
      return
    }

    if (hasFailedSourceLensPreviewDraft) {
      setSourceLensPendingFinish(false)
      cancelSourceLens(true)
    }
  }, [
    canCommitSourceLensDraft,
    hasFailedSourceLensPreviewDraft,
    sourceLensDraft,
    sourceLensPendingFinish
  ])

  useEffect(() => {
    if (!pendingAnchoredSourceLensTrigger) {
      return
    }

    if (sourceLensDraft) {
      const actions = pendingSourceLensActions.take(pendingAnchoredSourceLensTrigger.range)
      updatePendingAnchoredSourceLensTrigger(null)
      schedulePendingSourceLensActions(actions)
      return
    }

    if (
      !isDocumentEditingSurfaceActive ||
      editorState.workspace.sourceRevision !==
        pendingAnchoredSourceLensTrigger.sourceRevision
    ) {
      updatePendingAnchoredSourceLensTrigger(null)
      return
    }

    if (!isSameSourceRange(
      editorState.selectedSourceRange,
      pendingAnchoredSourceLensTrigger.range
    )) {
      updatePendingAnchoredSourceLensTrigger(null)
      return
    }

    if (editorState.compileStatus === 'failed') {
      const text = pendingAnchoredSourceLensTrigger.input.value
      const actions = pendingSourceLensActions.take(pendingAnchoredSourceLensTrigger.range)
      updatePendingAnchoredSourceLensTrigger(null)
      insertDocumentText(text)
      schedulePendingSourceLensActions(actions)
      return
    }

    const baseDraft = createSourceLensTriggerDraftForKey(editorState,
      pendingAnchoredSourceLensTrigger.key,
      { range: pendingAnchoredSourceLensTrigger.range })
    const triggerDraft = baseDraft && applyPendingSourceLensInputToDraft(
      baseDraft,
      pendingAnchoredSourceLensTrigger.input
    )
    if (!triggerDraft) {
      return
    }

    const finishRequested = pendingAnchoredSourceLensTrigger.finishRequested
    openSourceLensDraft(triggerDraft)
    if (finishRequested && sourceLensDraftRef.current) {
      setSourceLensPendingFinish(true)
    }
  }, [
    editorState.compileStatus,
    editorState.mode,
    editorState.activeEditingSurface,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset,
    editorState.selectedRenderedPositions.length,
    isDocumentEditingSurfaceActive,
    pendingAnchoredSourceLensTrigger,
    sourceLensDraft,
    insertDocumentText
  ])

  useEffect(() => {
    const direction = sourceLensExitMoveDirectionRef.current
    const resolveDocumentTargetMove = resolveDocumentTargetMoveRef.current
    if (!direction || sourceLensDraft || !resolveDocumentTargetMove) {
      return
    }

    sourceLensExitMoveDirectionRef.current = null
    if (
      direction === 'right' &&
      isSourceLensExitAtSourceEnd(editorStateRef.current)
    ) {
      closedSourceLensCommitTargetRef.current = null
      sourceLensExitLineInsertionRevisionRef.current =
        editorStateRef.current.workspace.sourceRevision
      insertDocumentLineBelow()
      return
    }
    const requestId = sourceLensExitMoveRequestRef.current + 1
    sourceLensExitMoveRequestRef.current = requestId
    resolveDocumentTargetMove(direction, 'character', () => {
      if (sourceLensExitMoveRequestRef.current === requestId) {
        sourceLensExitMoveRequestRef.current = 0
        closedSourceLensCommitTargetRef.current = null
      }
    })
  }, [
    sourceLensDraft,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset,
    insertDocumentLineBelow,
    sourceLensExitMoveSequence
  ])

  useEffect(() => {
    openDocumentTargetSourceLensDraft()
  }, [
    editorState.mode,
    editorState.activeEditingSurface,
    editorState.compileStatus,
    editorState.workspace.sourceRevision,
    editorState.documentInvisibleSourceTarget?.range.filePath,
    editorState.documentInvisibleSourceTarget?.range.start.offset,
    editorState.documentInvisibleSourceTarget?.range.end.offset,
    editorState.documentInvisibleSourceTarget?.anchorBoxes.length,
    editorState.documentProviderCoarseTarget?.range.filePath,
    editorState.documentProviderCoarseTarget?.range.start.offset,
    editorState.documentProviderCoarseTarget?.range.end.offset,
    editorState.documentProviderCoarseTarget?.anchorBoxes.length,
    sourceLensDraft
  ])

  function openSourceLensDraft(triggerDraft: SourceLensDraft): void {
    const pendingRange = pendingAnchoredSourceLensTriggerRef.current?.range ?? null
    const actions = pendingSourceLensActions.take(pendingRange)
    const sourceSurfaceRequest = createTriggeredSourceSurfaceRequest(triggerDraft)
    if (
      sourceSurfaceRequest &&
      documentTargetSourceSurfaceResolverRef.current?.(sourceSurfaceRequest)
    ) {
      updatePendingAnchoredSourceLensTrigger(null)
      closedSourceLensCommitTargetRef.current = null
      sourceLensExitMoveDirectionRef.current = null
      schedulePendingSourceLensActions(actions)
      return
    }
    sourceLensSessionSequenceRef.current += 1
    const nextDraft = createLanguageVersionedSourceLensDraft(
      triggerDraft,
      sourceLensSessionSequenceRef.current
    )
    updateDocumentSelectionActivationRequest(null)
    updatePendingAnchoredSourceLensTrigger(null)
    closedSourceLensCommitTargetRef.current = null
    sourceLensExitMoveDirectionRef.current = null
    sourceLensEditPlanner.discardPending()
    sourceLensDraftRef.current = nextDraft
    setSourceLensDraft(nextDraft)
    setSourceLensPendingFinish(false)
    schedulePendingSourceLensActions(actions)
  }

  function updatePendingAnchoredSourceLensTrigger(
    trigger: PendingAnchoredSourceLensTrigger | null
  ): void {
    if (pendingAnchoredSourceLensTriggerRef.current?.range !== trigger?.range) {
      const pendingRange = pendingAnchoredSourceLensTriggerRef.current?.range ?? null
      pendingSourceLensActions.discard(pendingRange)
    }
    pendingAnchoredSourceLensTriggerRef.current = trigger
    setPendingAnchoredSourceLensTrigger(trigger)
  }

  function openPendingAnchoredSourceLensTrigger(
    key: PendingAnchoredSourceLensTriggerKey
  ): boolean {
    const triggerDraft = createSourceLensTriggerDraftForKey(editorState, key)
    if (triggerDraft) {
      openSourceLensDraft(triggerDraft)
      return true
    }

    return requestAnchoredSourceLensTrigger(key)
  }

  function requestAnchoredSourceLensTrigger(
    key: PendingAnchoredSourceLensTriggerKey
  ): boolean {
    const sourceState = editorStateRef.current
    const range =
      sourceState.selectedSourceRange ?? createEmptyDocumentStartSourceRange(sourceState)
    if (!range || range.start.offset !== range.end.offset) {
      return false
    }

    updatePendingAnchoredSourceLensTrigger({
      key,
      range,
      sourceRevision: sourceState.workspace.sourceRevision,
      input: createPendingSourceLensInput(key),
      finishRequested: false
    })
    setEditorState((currentState) =>
      applyDocumentTargetMoveIntent(currentState, {
        kind: 'placeholder-anchor',
        range
      }) ?? currentState
    )
    return true
  }

  function insertQueuedSourceLensText(text: string): boolean {
    if (!text) return false
    if (pendingSourceLensInput.insertText(text)) return true
    const draft = sourceLensDraftRef.current
    if (!draft || !draft.triggerKind) return false
    const nextDraft = insertQueuedSourceLensDraftText(draft, text)
    sourceLensDraftRef.current = nextDraft
    setSourceLensDraft(nextDraft)
    setSourceLensPendingFinish(false)
    sourceLensEditPlanner.request(nextDraft)
    return true
  }

  function queuePendingSourceLensAction(action: PendingSourceLensAction): boolean {
    const trigger = pendingAnchoredSourceLensTriggerRef.current
    if (!trigger) return false
    pendingSourceLensActions.enqueue(trigger.range, action)
    return true
  }

  function openLabelTriggerSourceLens(): boolean {
    const triggerDraft = createLabelTriggerSourceLensDraft(editorState)
    if (!triggerDraft) {
      return false
    }

    openSourceLensDraft(triggerDraft)
    return true
  }

  function openDocumentTargetSourceLensDraft(): boolean {
    const sourceState = editorStateRef.current
    if (
      sourceLensDraftRef.current ||
      sourceLensExitMoveDirectionRef.current !== null ||
      sourceLensExitMoveRequestRef.current !== 0 ||
      sourceState.documentAnchorPageCountRecovery !== null
    ) {
      return false
    }

    const lineInsertionRevision = sourceLensExitLineInsertionRevisionRef.current
    if (lineInsertionRevision !== null) {
      if (lineInsertionRevision === sourceState.workspace.sourceRevision) {
        return false
      }
      sourceLensExitLineInsertionRevisionRef.current = null
    }

    const documentTargetDraft = createDocumentTargetSourceLensDraft(sourceState)
    if (!documentTargetDraft) {
      return false
    }

    if (documentTargetSourceSurfaceResolverRef.current?.({
      range: documentTargetDraft.range
    })) {
      return true
    }

    openSourceLensDraft(documentTargetDraft)
    return true
  }

  function requestDocumentSelectionActivation(range: SourceRange | null): void {
    if (!range) {
      updateDocumentSelectionActivationRequest(null)
      return
    }
    if (sourceLensDraftRef.current) {
      return
    }
    updateDocumentSelectionActivationRequest({
      range,
      sourceRevision: editorStateRef.current.workspace.sourceRevision
    })
  }

  function updateDocumentSelectionActivationRequest(
    request: DocumentSelectionActivationRequest | null
  ): void {
    documentSelectionActivationRequestRef.current = request
    setDocumentSelectionActivationRequest(request)
  }

  function handleOpenSourceLens(): void {
    const documentTargetDraft = createDocumentTargetSourceLensDraft(editorState)
    if (documentTargetDraft) {
      if (documentTargetSourceSurfaceResolverRef.current?.({
        range: documentTargetDraft.range
      })) {
        return
      }
      openSourceLensDraft(documentTargetDraft)
      return
    }

    if (
      !editorState.selectedSourceRange ||
      !selectedWorkspaceSourceText ||
      editorState.selectedRenderedSelectionBoxes.length === 0
    ) {
      return
    }

    if (documentTargetSourceSurfaceResolverRef.current?.({
      range: editorState.selectedSourceRange
    })) {
      return
    }

    openSourceLensDraft({
      range: editorState.selectedSourceRange,
      value: selectedWorkspaceSourceText,
      originalValue: selectedWorkspaceSourceText,
      anchorBoxes: editorState.selectedRenderedSelectionBoxes.map((box) => ({ ...box })),
      sourceRevision: editorState.workspace.sourceRevision,
      languageVersion: 1
    })
  }

  function handleChangeSourceLensDraft(value: string): void {
    const draft = sourceLensDraftRef.current
    if (!draft) {
      return
    }

    const nextDraft = {
      ...draft,
      value,
      languageVersion: (draft.languageVersion ?? 1) + 1,
      sourceEditPlan: undefined,
      planningFailure: undefined
    }
    sourceLensDraftRef.current = nextDraft
    setSourceLensDraft(nextDraft)
    setSourceLensPendingFinish(false)
    sourceLensExitMoveDirectionRef.current = null
    sourceLensEditPlanner.request(nextDraft)
  }

  function handleCommitSourceLens(requestedExitDirection?: DocumentArrowDirection): void {
    const draft = sourceLensDraftRef.current
    if (!draft) {
      return
    }
    const exitDirection = requestedExitDirection ?? sourceLensExitMoveDirectionRef.current ??
      (shouldUseDocumentTargetSourceLensExitMove(draft.triggerKind) ? 'right' : null)
    if (shouldUseDocumentTargetSourceLensExitMove(draft.triggerKind)) {
      closedSourceLensCommitTargetRef.current = createClosedSourceLensCommitTarget({
        draft, replacement: draft.value,
        sourceRevision: editorStateRef.current.workspace.sourceRevision,
        exitDirection: exitDirection ?? 'right'
      })
    }
    scheduleSourceLensExitMove(exitDirection ?? undefined)

    if (draft.value === draft.originalValue) {
      setEditorState((state) => restoreSourceLensAnchorSelection(state, draft, exitDirection ?? undefined))
      sourceLensEditPlanner.discardPending()
      sourceLensDraftRef.current = null
      setSourceLensDraft(null)
      if (!isInlineFunctionArgumentDraft(draft)) requestSourceLensFocusReturn()
      return
    }

    if (!hasSuccessfulSourceLensPreviewDraftForValue({
      state: editorStateRef.current,
      draft
    })) {
      return
    }

    const repository = sourceRepository()
    const snapshot = repository.getSnapshot()
    const file = snapshot.files.get(draft.range.filePath)
    const originalSource = file?.text.getText()
    if (!file || originalSource === undefined || snapshot.revision !== draft.sourceRevision) {
      return
    }

    const replacement = createSourceLensDraftReplacement(draft)
    const editRange = createSourceLensDraftEditRange({
      draft,
      source: originalSource
    })
    const editSelection = createSourceSelectionForRange({
      source: originalSource,
      mainFilePath: draft.range.filePath,
      selectedSourceRange: editRange
    })
    const beforeSelection = createSourceSelectionForRange({
      source: originalSource,
      mainFilePath: draft.range.filePath,
      selectedSourceRange: draft.range
    })
    if (!editRange || !editSelection || !beforeSelection) {
      return
    }
    const result = repository.applyWorkspaceTextEdit({
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      label: 'Edit source lens',
      code: 'tylina.sourceLens.finish',
      files: [{
        filePath: draft.range.filePath,
        fileVersion: file.version,
        edits: [{
          start: editSelection.start,
          end: editSelection.end,
          insert: replacement
        }],
        beforeSelections: [{
          anchor: beforeSelection.start,
          head: beforeSelection.end
        }],
        afterSelections: [{
          anchor: editSelection.start + replacement.length,
          head: editSelection.start + replacement.length
        }]
      }]
    })
    if (result.status !== 'applied') {
      return
    }
    const committedSource = result.snapshot.files.get(draft.range.filePath)?.text.getText()
    if (committedSource === undefined) {
      return
    }
    const inlineDraft = isInlineFunctionArgumentDraft(draft) ? draft : null
    const selectedSourceRange = inlineDraft
      ? transformInlineFunctionArgumentOwner({
          draft: inlineDraft,
          editRange,
          nextSource: committedSource,
          replacement
        })
      : createCollapsedSourceRange({
          source: committedSource,
          mainFilePath: draft.range.filePath,
          offset: editSelection.start + replacement.length
        })
    closedSourceLensCommitTargetRef.current = inlineDraft
      ? null
      : createClosedSourceLensCommitTarget({
          draft,
          editRange,
          replacement,
          sourceRevision: result.snapshot.revision,
          exitDirection: exitDirection ?? 'right'
        })
    setEditorState((state) => ({
      ...projectWorkspaceSourceSnapshot(state, result.snapshot),
      sourceLensPreview: null,
      compileError: null,
      selectedSourceRange,
      selectionLadderStack: [],
      documentStructureSelectionReturnTarget: inlineDraft
        ? transformInlineFunctionArgumentReturnTarget({
            target: state.documentStructureSelectionReturnTarget,
            draft: inlineDraft,
            editRange,
            nextSource: committedSource,
            replacement
          })
        : null,
      documentInvisibleSourceTarget: null,
      documentProviderCoarseTarget: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: inlineDraft
        ? inlineDraft.anchorBoxes.map((box) => ({ ...box }))
        : []
    }))
    sourceLensEditPlanner.discardPending()
    sourceLensDraftRef.current = null
    setSourceLensDraft(null)
    setSourceLensPendingFinish(false)
    if (!inlineDraft) requestSourceLensFocusReturn()
  }

  function handleCancelSourceLens(): void {
    updateDocumentSelectionActivationRequest(null)
    updatePendingAnchoredSourceLensTrigger(null)
    const draft = sourceLensDraftRef.current
    const shouldExitDocumentTarget = shouldUseDocumentTargetSourceLensExitMove(
      draft?.triggerKind
    )
    if (draft && shouldExitDocumentTarget) {
      closedSourceLensCommitTargetRef.current = createClosedSourceLensCommitTarget({
        draft, replacement: draft.value,
        sourceRevision: editorStateRef.current.workspace.sourceRevision
      })
      scheduleSourceLensExitMove('right')
    }
    cancelSourceLens(shouldExitDocumentTarget)
  }

  function handleDismissSourceLens(): void {
    updateDocumentSelectionActivationRequest(null)
    cancelSourceLens(false)
  }

  function cancelSourceLens(preserveExitMove: boolean): void {
    const draft = sourceLensDraftRef.current
    const exitDirection = preserveExitMove ? sourceLensExitMoveDirectionRef.current ?? undefined : undefined
    if (!preserveExitMove) {
      sourceLensExitMoveDirectionRef.current = null
    }
    setEditorState((state) => restoreSourceLensAnchorSelection(state, draft, exitDirection))
    sourceLensEditPlanner.discardPending()
    sourceLensDraftRef.current = null
    setSourceLensDraft(null)
    setSourceLensPendingFinish(false)
    if (!isInlineFunctionArgumentDraft(draft)) requestSourceLensFocusReturn()
  }

  function requestSourceLensFinish(direction?: DocumentArrowDirection): void {
    const draft = sourceLensDraftRef.current
    if (!draft) {
      return
    }

    const exitDirection = direction ??
      (shouldUseDocumentTargetSourceLensExitMove(draft.triggerKind) ? 'right' : undefined)
    if (shouldUseDocumentTargetSourceLensExitMove(draft.triggerKind)) {
      closedSourceLensCommitTargetRef.current = {
        filePath: draft.range.filePath,
        offset: exitDirection === 'left' || exitDirection === 'up'
          ? draft.range.start.offset : draft.range.end.offset,
        sourceRevision: editorStateRef.current.workspace.sourceRevision, exitDirection: exitDirection ?? 'right'
      }
    }
    scheduleSourceLensExitMove(exitDirection)

    if (sourceLensDraftRequiresEditPlan(draft)) {
      sourceLensEditPlanner.request(draft)
      setSourceLensPendingFinish(true)
      return
    }

    const currentState = editorStateRef.current
    switch (createSourceLensFinishDisposition({ state: currentState, draft })) {
      case 'commit':
        handleCommitSourceLens()
        return
      case 'cancel':
        cancelSourceLens(true)
        return
      case 'preview-and-wait': {
        const source =
          currentState.workspace.files[draft.range.filePath]?.contents
        const editRange = source === undefined
          ? null
          : createSourceLensDraftEditRange({ draft, source })
        if (!editRange) {
          const failedDraft = {
            ...draft,
            sourceEditPlan: undefined,
            planningFailure: true as const
          }
          sourceLensDraftRef.current = failedDraft
          setSourceLensDraft(failedDraft)
          setSourceLensPendingFinish(false)
          return
        }
        setEditorState((nextState) =>
          applySourceLensPreviewDraft(nextState, {
            sessionId: requireSourceLensSessionId(draft),
            range: draft.range,
            editRange,
            replacement: createSourceLensDraftReplacement(draft),
            retainedSelectionRange: draft.ownerRange
          })
        )
        break
      }
      case 'wait':
        break
    }
    setSourceLensPendingFinish(true)
  }

  function handleDocumentFeedbackTarget(
    currentState: EditorState,
    target: DocumentTarget | null
  ): boolean {
    const closedSourceLensCommitTarget = closedSourceLensCommitTargetRef.current
    if (
      shouldExitClosedSourceLensTarget({
        commitTarget: closedSourceLensCommitTarget,
        sourceRevision: currentState.workspace.sourceRevision,
        selectedSourceRange: currentState.selectedSourceRange,
        target
      })
    ) {
      const exitDirection = closedSourceLensCommitTarget?.exitDirection ?? 'right'
      if (sourceLensExitMoveRequestRef.current === 0) {
        scheduleSourceLensExitMove(exitDirection)
      }
      return true
    }
    if (
      matchesClosedSourceLensCommitTarget({
        commitTarget: closedSourceLensCommitTarget,
        sourceRevision: currentState.workspace.sourceRevision,
        selectedSourceRange: currentState.selectedSourceRange
      })
    ) {
      closedSourceLensCommitTargetRef.current = null
    }
    return false
  }

  function scheduleSourceLensExitMove(direction?: DocumentArrowDirection): void {
    if (!direction || sourceLensExitMoveDirectionRef.current === direction) {
      return
    }

    sourceLensExitMoveDirectionRef.current = direction
    setSourceLensExitMoveSequence((sequence) => sequence + 1)
  }

  function requestSourceLensFocusReturn(): void {
    setSourceLensFocusReturnRequest((request) => request + 1)
  }

  function requestSourceLensHistory(direction: SourceLensHistoryRequest['direction']): void {
    if (!sourceLensDraftRef.current) {
      return
    }
    setSourceLensHistoryRequest((request) => ({
      id: (request?.id ?? 0) + 1,
      direction
    }))
  }

  return {
    sourceLensDraft,
    sourceLensDraftRef,
    documentSelectionActivationPending: documentSelectionActivationRequest !== null,
    documentSelectionActivationRequestRef,
    sourceLensFocusReturnRequest,
    sourceLensHistoryRequest,
    sourceLensPendingFinish,
    pendingAnchoredSourceLensTriggerRef,
    sourceLensLanguageContext,
    hasSourceLensPreviewDraft,
    canCommitSourceLensDraft,
    openSourceLensDraft,
    openPendingAnchoredSourceLensTrigger,
    insertQueuedSourceLensText,
    queuePendingSourceLensAction,
    handlePendingSourceLensKey: pendingSourceLensInput.handleKey,
    readPendingSourceLensSelection: pendingSourceLensInput.readSelection,
    cutPendingSourceLensSelection: pendingSourceLensInput.cutSelection,
    openLabelTriggerSourceLens,
    openDocumentTargetSourceLensDraft,
    requestDocumentSelectionActivation,
    handleOpenSourceLens,
    handleChangeSourceLensDraft,
    handleCommitSourceLens,
    handleCancelSourceLens,
    handleDismissSourceLens,
    requestSourceLensFinish,
    requestSourceLensHistory,
    handleDocumentFeedbackTarget
  }
}

function createTriggeredSourceSurfaceRequest(
  draft: SourceLensDraft
): SourceEditSurfaceRequest | null {
  if (
    draft.range.start.offset !== draft.range.end.offset ||
    (draft.triggerKind !== 'code' &&
      draft.triggerKind !== 'inline-math' &&
      draft.triggerKind !== 'reference')
  ) {
    return null
  }

  const replacement = createUnplannedSourceLensDraftReplacement(draft)
  const selection = draft.initialSelection ?? {
    start: replacement.length,
    end: replacement.length
  }
  return {
    range: draft.range,
    initialEdit: { replacement, selection }
  }
}
