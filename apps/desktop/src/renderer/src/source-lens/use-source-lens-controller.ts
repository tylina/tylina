import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction
} from 'react'
import type { DocumentTarget } from '@tylina/document-intelligence'

import {
  applyDocumentTargetMoveIntent,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  applySourceLensPreviewDraft,
  cancelSourceLensPreviewDraft,
  commitSourceLensPreviewDraft,
  type DocumentArrowDirection,
  type DocumentMoveGranularity,
  type EditorState
} from '../editor/state'
import {
  canCommitSourceLensDraftValue,
  createClosedSourceLensCommitTarget,
  createDocumentTargetSourceLensDraft,
  createLabelTriggerSourceLensDraft,
  createSourceLensDraftReplacement,
  hasSuccessfulSourceLensPreviewDraftForValue,
  matchesClosedSourceLensCommitTarget,
  shouldExitClosedSourceLensInvisibleTarget,
  shouldPreviewSourceLensDraftBeforeFinish,
  shouldUseDocumentTargetSourceLensExitMove,
  type ClosedSourceLensCommitTarget,
  type SourceLensDraft
} from './model'
import {
  createEmptyDocumentStartSourceRange,
  createLanguageVersionedSourceLensDraft,
  createSourceLensLanguageContextForDraft,
  createSourceLensTriggerDraftForKey,
  isSameSourceRange,
  type PendingAnchoredSourceLensTrigger,
  type PendingAnchoredSourceLensTriggerKey
} from './app-bridge'

export type SourceLensExitTargetResolver = (
  sourceState: EditorState,
  direction: DocumentArrowDirection,
  granularity?: DocumentMoveGranularity,
  onSettled?: () => void
) => void

export interface SourceLensController {
  sourceLensDraft: SourceLensDraft | null
  sourceLensDraftRef: MutableRefObject<SourceLensDraft | null>
  sourceLensFocusReturnRequest: number
  pendingAnchoredSourceLensTriggerRef: MutableRefObject<PendingAnchoredSourceLensTrigger | null>
  sourceLensLanguageContext: ReturnType<typeof createSourceLensLanguageContextForDraft>
  hasSourceLensPreviewDraft: boolean
  canCommitSourceLensDraft: boolean
  sourceLensError: string | null
  openSourceLensDraft(triggerDraft: SourceLensDraft): void
  openPendingAnchoredSourceLensTrigger(key: PendingAnchoredSourceLensTriggerKey): boolean
  openLabelTriggerSourceLens(): boolean
  openDocumentTargetSourceLensDraft(): boolean
  handleOpenSourceLens(): void
  handleChangeSourceLensDraft(value: string): void
  handleCommitSourceLens(exitDirection?: DocumentArrowDirection): void
  handleCancelSourceLens(): void
  requestSourceLensFinish(direction?: DocumentArrowDirection): void
  handleDocumentFeedbackTarget(currentState: EditorState, target: DocumentTarget | null): void
}

export function useSourceLensController({
  editorState,
  editorStateRef,
  setEditorState,
  isDocumentEditingSurfaceActive,
  selectedWorkspaceSourceText,
  resolveDocumentTargetMoveFromStateRef
}: {
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  isDocumentEditingSurfaceActive: boolean
  selectedWorkspaceSourceText: string | null
  resolveDocumentTargetMoveFromStateRef: MutableRefObject<SourceLensExitTargetResolver | null>
}): SourceLensController {
  const [sourceLensDraft, setSourceLensDraft] = useState<SourceLensDraft | null>(null)
  const sourceLensDraftRef = useRef<SourceLensDraft | null>(null)
  sourceLensDraftRef.current = sourceLensDraft
  const [sourceLensFocusReturnRequest, setSourceLensFocusReturnRequest] = useState(0)
  const [sourceLensPendingFinish, setSourceLensPendingFinish] = useState(false)
  const [pendingAnchoredSourceLensTrigger, setPendingAnchoredSourceLensTrigger] =
    useState<PendingAnchoredSourceLensTrigger | null>(null)
  const pendingAnchoredSourceLensTriggerRef =
    useRef<PendingAnchoredSourceLensTrigger | null>(null)
  pendingAnchoredSourceLensTriggerRef.current = pendingAnchoredSourceLensTrigger
  const closedSourceLensCommitTargetRef =
    useRef<ClosedSourceLensCommitTarget | null>(null)
  const sourceLensExitMoveDirectionRef = useRef<DocumentArrowDirection | null>(null)
  const sourceLensExitMoveRequestRef = useRef(0)
  const sourceLensLanguageContext = createSourceLensLanguageContextForDraft({
    state: editorState,
    draft: sourceLensDraft
  })
  const hasSourceLensPreviewDraft =
    editorState.pendingSourcePatch?.kind === 'source-lens-preview'
  const hasSuccessfulSourceLensPreviewDraft =
    hasSuccessfulSourceLensPreviewDraftForValue({
      state: editorState,
      draft: sourceLensDraft
    })
  const canCommitSourceLensDraft =
    canCommitSourceLensDraftValue({
      draft: sourceLensDraft,
      hasSuccessfulPreviewDraft: hasSuccessfulSourceLensPreviewDraft
    })
  const sourceLensError =
    sourceLensDraft && hasSourceLensPreviewDraft && editorState.compileStatus === 'failed'
      ? editorState.compileError
      : null

  useEffect(() => {
    if (!sourceLensDraft) {
      return
    }

    if (
      !isDocumentEditingSurfaceActive ||
      editorState.workspace.sourceRevision !== sourceLensDraft.sourceRevision ||
      !isSameSourceRange(editorState.selectedSourceRange, sourceLensDraft.range)
    ) {
      setEditorState((currentState) => cancelSourceLensPreviewDraft(currentState))
      sourceLensDraftRef.current = null
      setSourceLensDraft(null)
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
    if (!pendingAnchoredSourceLensTrigger) {
      return
    }

    if (sourceLensDraft) {
      updatePendingAnchoredSourceLensTrigger(null)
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

    const triggerDraft = createSourceLensTriggerDraftForKey(
      editorState,
      pendingAnchoredSourceLensTrigger.key,
      { range: pendingAnchoredSourceLensTrigger.range }
    )
    if (!triggerDraft) {
      return
    }

    updatePendingAnchoredSourceLensTrigger(null)
    openSourceLensDraft(triggerDraft)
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

    if (sourceLensError) {
      setSourceLensPendingFinish(false)
      handleCancelSourceLens()
    }
  }, [canCommitSourceLensDraft, sourceLensDraft, sourceLensError, sourceLensPendingFinish])

  useEffect(() => {
    const direction = sourceLensExitMoveDirectionRef.current
    const resolveDocumentTargetMoveFromState = resolveDocumentTargetMoveFromStateRef.current
    if (!direction || sourceLensDraft || !resolveDocumentTargetMoveFromState) {
      return
    }

    sourceLensExitMoveDirectionRef.current = null
    const requestId = sourceLensExitMoveRequestRef.current + 1
    sourceLensExitMoveRequestRef.current = requestId
    resolveDocumentTargetMoveFromState(editorStateRef.current, direction, 'character', () => {
      if (sourceLensExitMoveRequestRef.current === requestId) {
        sourceLensExitMoveRequestRef.current = 0
      }
    })
  }, [
    sourceLensDraft,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset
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
    const nextDraft = createLanguageVersionedSourceLensDraft(triggerDraft)
    updatePendingAnchoredSourceLensTrigger(null)
    sourceLensDraftRef.current = nextDraft
    setSourceLensDraft(nextDraft)
  }

  function updatePendingAnchoredSourceLensTrigger(
    trigger: PendingAnchoredSourceLensTrigger | null
  ): void {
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
      sourceRevision: sourceState.workspace.sourceRevision
    })
    setEditorState((currentState) =>
      applyDocumentTargetMoveIntent(currentState, {
        kind: 'placeholder-anchor',
        range
      }) ?? currentState
    )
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
    if (sourceLensDraft || sourceLensExitMoveRequestRef.current !== 0) {
      return false
    }

    const documentTargetDraft = createDocumentTargetSourceLensDraft(editorState)
    if (!documentTargetDraft) {
      return false
    }

    setSourceLensDraft(createLanguageVersionedSourceLensDraft(documentTargetDraft))
    return true
  }

  function handleOpenSourceLens(): void {
    const documentTargetDraft = createDocumentTargetSourceLensDraft(editorState)
    if (documentTargetDraft) {
      setSourceLensDraft(createLanguageVersionedSourceLensDraft(documentTargetDraft))
      return
    }

    if (
      !editorState.selectedSourceRange ||
      !selectedWorkspaceSourceText ||
      editorState.selectedRenderedSelectionBoxes.length === 0
    ) {
      return
    }

    setSourceLensDraft({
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
      languageVersion: (draft.languageVersion ?? 1) + 1
    }
    sourceLensDraftRef.current = nextDraft
    setSourceLensDraft(nextDraft)
    setEditorState((currentState) =>
      applySourceLensPreviewDraft(currentState, {
        range: nextDraft.range,
        replacement: createSourceLensDraftReplacement(nextDraft)
      })
    )
  }

  function handleCommitSourceLens(exitDirection?: DocumentArrowDirection): void {
    const draft = sourceLensDraftRef.current
    if (!draft) {
      return
    }

    scheduleDocumentTargetSourceLensExitMove(
      exitDirection ?? sourceLensExitMoveDirectionRef.current ?? 'down'
    )

    if (draft.value === draft.originalValue) {
      closedSourceLensCommitTargetRef.current = null
      setEditorState((currentState) => restoreSourceLensAnchorSelection(currentState))
      sourceLensDraftRef.current = null
      setSourceLensDraft(null)
      requestSourceLensFocusReturn()
      return
    }

    if (
      !canCommitSourceLensDraftValue({
        draft,
        hasSuccessfulPreviewDraft: hasSuccessfulSourceLensPreviewDraftForValue({
          state: editorStateRef.current,
          draft
        })
      })
    ) {
      return
    }

    const replacement = createSourceLensDraftReplacement(draft)
    closedSourceLensCommitTargetRef.current = createClosedSourceLensCommitTarget({
      draft,
      replacement,
      sourceRevision: editorStateRef.current.workspace.sourceRevision + 1
    })
    setEditorState((currentState) => {
      const draftedState = applySourceLensPreviewDraft(currentState, {
        range: draft.range,
        replacement
      })

      return commitSourceLensPreviewDraft(draftedState)
    })
    sourceLensDraftRef.current = null
    setSourceLensDraft(null)
    requestSourceLensFocusReturn()
  }

  function handleCancelSourceLens(): void {
    setEditorState((currentState) => restoreSourceLensAnchorSelection(currentState))
    sourceLensDraftRef.current = null
    setSourceLensDraft(null)
    setSourceLensPendingFinish(false)
    requestSourceLensFocusReturn()
  }

  function requestSourceLensFinish(direction?: DocumentArrowDirection): void {
    const draft = sourceLensDraftRef.current
    if (!draft) {
      return
    }

    const exitDirection = direction ?? 'down'

    if (
      canCommitSourceLensDraftValue({
        draft,
        hasSuccessfulPreviewDraft: hasSuccessfulSourceLensPreviewDraftForValue({
          state: editorStateRef.current,
          draft
        })
      })
    ) {
      handleCommitSourceLens(direction)
      return
    }

    if (
      shouldPreviewSourceLensDraftBeforeFinish({
        draft,
        hasPreviewDraft: hasSourceLensPreviewDraft
      })
    ) {
      scheduleDocumentTargetSourceLensExitMove(exitDirection)
      setEditorState((currentState) =>
        applySourceLensPreviewDraft(currentState, {
          range: draft.range,
          replacement: createSourceLensDraftReplacement(draft)
        })
      )
      setSourceLensPendingFinish(true)
      return
    }

    if (sourceLensError) {
      scheduleDocumentTargetSourceLensExitMove(exitDirection)
      handleCancelSourceLens()
      return
    }

    scheduleDocumentTargetSourceLensExitMove(exitDirection)
    setSourceLensPendingFinish(true)
  }

  function handleDocumentFeedbackTarget(
    currentState: EditorState,
    target: DocumentTarget | null
  ): void {
    const closedSourceLensCommitTarget = closedSourceLensCommitTargetRef.current
    if (
      shouldExitClosedSourceLensInvisibleTarget({
        commitTarget: closedSourceLensCommitTarget,
        sourceRevision: currentState.workspace.sourceRevision,
        selectedSourceRange: currentState.selectedSourceRange,
        target
      })
    ) {
      closedSourceLensCommitTargetRef.current = null
      sourceLensExitMoveDirectionRef.current = 'right'
      return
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
  }

  function scheduleDocumentTargetSourceLensExitMove(direction?: DocumentArrowDirection): void {
    if (!direction || !shouldUseDocumentTargetSourceLensExitMove(sourceLensDraft?.triggerKind)) {
      return
    }

    sourceLensExitMoveDirectionRef.current = direction
  }

  function requestSourceLensFocusReturn(): void {
    setSourceLensFocusReturnRequest((request) => request + 1)
  }

  function restoreSourceLensAnchorSelection(currentState: EditorState): EditorState {
    const cancelledState = cancelSourceLensPreviewDraft(currentState)
    if (!sourceLensDraft || sourceLensDraft.triggerKind) {
      return cancelledState
    }

    const restoredRangeState = applySelectedSourceRange(cancelledState, sourceLensDraft.range)
    return applySelectedRenderedSelectionBoxes(restoredRangeState, sourceLensDraft.anchorBoxes)
  }

  return {
    sourceLensDraft,
    sourceLensDraftRef,
    sourceLensFocusReturnRequest,
    pendingAnchoredSourceLensTriggerRef,
    sourceLensLanguageContext,
    hasSourceLensPreviewDraft,
    canCommitSourceLensDraft,
    sourceLensError,
    openSourceLensDraft,
    openPendingAnchoredSourceLensTrigger,
    openLabelTriggerSourceLens,
    openDocumentTargetSourceLensDraft,
    handleOpenSourceLens,
    handleChangeSourceLensDraft,
    handleCommitSourceLens,
    handleCancelSourceLens,
    requestSourceLensFinish,
    handleDocumentFeedbackTarget
  }
}
