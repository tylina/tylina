import { useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import {
  resolveSourceRangeForHit as resolveHitWithProvider,
  type DocumentTarget,
  type RenderedHitResolutionMode,
  type SourceRange
} from '@tylina/document-intelligence'

import type { TylinaApi } from '../../../shared/document-intelligence'
import {
  applyDocumentDoubleClickSelection,
  applyDocumentBlankPointPlaceholderAnchor,
  applyDocumentPointTargetResolution,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  canDocumentInteractWithSourceRange,
  canApplyResolvedDocumentDragSelection,
  createDocumentInteractableFilePaths,
  createEditorCompileWorkspace,
  createRenderedHitForPagePoint,
  readActiveDocumentInlineMarkupSourceProjection,
  restoreDocumentInlineMarkupSourceRange,
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import { nextSourceOffset } from '../editor/source-text'
import {
  createDocumentPointerEndAction,
  isDocumentDragPastClickTolerance
} from './pointer-interaction'
import {
  measureDocumentInteraction,
  measureDocumentInteractionPromise
} from './document-interaction-performance'
import {
  applyDocumentPointerSelectionPreview,
  applyResolvedDocumentPointerSelection,
  createDocumentDragPointerSelection,
  createDocumentShiftClickPointerSelection,
  resolveDocumentPointerSelectionTarget,
  type DocumentPointerSelection
} from './document-pointer-selection'
import type { PreviewPagePoint, PreviewPagePointerPoint } from './preview-pane'
import type { DocumentRenderedPositionPreference } from './use-rendered-source-feedback'

type DocumentPageHitProvider = Pick<
  TylinaApi['documentIntelligence'],
  'resolveSourceRangeForHit' | 'documentLinkTargetForHit' | 'documentTargetForSourceOffset'
>

interface DocumentDragAnchor extends PreviewPagePointerPoint {
  renderGeneration: number
  sourceRevision: number
}

interface DocumentSelectionDoubleClickCandidate {
  selectedSourceRange: SourceRange
  selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  workspaceRootPath: EditorState['workspace']['rootPath']
  workspaceMainFilePath: EditorState['workspace']['mainFilePath']
  renderGeneration: number
  sourceRevision: number
  nextPointerSequenceId: number
  readyPointerSequenceId: number | null
}

interface DocumentDragResolutionJob {
  sourceState: EditorState
  point: PreviewPagePointerPoint
  requestId: number
  requireActiveDrag: boolean
  resolve(): void
}

interface DocumentDragResolutionQueue {
  anchor: DocumentDragAnchor
  anchorRangePromise: Promise<SourceRange | null> | null
  lastFocusPoint: PreviewPagePoint | null
  lastFocusRangePromise: Promise<SourceRange | null> | null
  pendingJob: DocumentDragResolutionJob | null
  running: boolean
  stopped: boolean
}

function createDocumentDragResolutionQueue(
  anchor: DocumentDragAnchor
): DocumentDragResolutionQueue {
  return {
    anchor,
    anchorRangePromise: null,
    lastFocusPoint: null,
    lastFocusRangePromise: null,
    pendingJob: null,
    running: false,
    stopped: false
  }
}

function stopDocumentDragResolutionQueue(
  queue: DocumentDragResolutionQueue | null
): void {
  if (!queue || queue.stopped) return
  queue.stopped = true
  queue.pendingJob?.resolve()
  queue.pendingJob = null
}

export interface DocumentPageInteractions {
  renderedPositionPreferenceRef: MutableRefObject<DocumentRenderedPositionPreference | null>
  isDocumentDragSelectionActive: boolean
  handlePreviewPageDragStart(point: PreviewPagePointerPoint): void
  handlePreviewPageDragMove(point: PreviewPagePointerPoint): void
  handlePreviewPageDragEnd(point: PreviewPagePointerPoint): Promise<void>
  handlePreviewPageDragCancel(): void
  handlePreviewPageDoubleClick(point: PreviewPagePoint): void
  handlePreviewPagePoint(point: PreviewPagePoint): void
  handlePreviewPageFollowLink(
    point: PreviewPagePoint
  ): ReturnType<TylinaApi['documentIntelligence']['documentLinkTargetForHit']>
}

export function useDocumentPageInteractions({
  documentIntelligence,
  editorStateRef,
  setEditorState,
  sourceLensDraftRef,
  onDocumentTargetResolved,
  onRequestDocumentSelectionActivation
}: {
  documentIntelligence: DocumentPageHitProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceLensDraftRef: MutableRefObject<unknown | null>
  onDocumentTargetResolved?(target: DocumentTarget | null): void
  onRequestDocumentSelectionActivation?(range: SourceRange | null): void
}): DocumentPageInteractions {
  const documentDragAnchorRef = useRef<DocumentDragAnchor | null>(null)
  const renderedPositionPreferenceRef =
    useRef<DocumentRenderedPositionPreference | null>(null)
  const documentPointRequestIdRef = useRef(0)
  const documentPointerSequenceIdRef = useRef(0)
  const selectionDoubleClickCandidateRef =
    useRef<DocumentSelectionDoubleClickCandidate | null>(null)
  const documentDragRequestIdRef = useRef(0)
  const documentDragLastAppliedRequestIdRef = useRef(0)
  const documentDragResolutionQueueRef =
    useRef<DocumentDragResolutionQueue | null>(null)
  const [isDocumentDragSelectionActive, setIsDocumentDragSelectionActive] =
    useState(false)

  function handlePreviewPageDragStart({
    pageIndex,
    pagePoint,
    clientPoint,
    shiftKey
  }: PreviewPagePointerPoint): void {
    if (sourceLensDraftRef.current) {
      selectionDoubleClickCandidateRef.current = null
      return
    }

    const pointerSequenceId = ++documentPointerSequenceIdRef.current
    selectionDoubleClickCandidateRef.current =
      advanceDocumentSelectionDoubleClickCandidate({
        candidate: selectionDoubleClickCandidateRef.current,
        state: editorStateRef.current,
        point: { pageIndex, pagePoint },
        pointerSequenceId,
        shiftKey
      })
    stopDocumentDragResolutionQueue(documentDragResolutionQueueRef.current)
    documentPointRequestIdRef.current += 1
    documentDragRequestIdRef.current += 1
    documentDragLastAppliedRequestIdRef.current = 0
    setIsDocumentDragSelectionActive(false)
    const anchor = {
      pageIndex,
      pagePoint,
      clientPoint,
      shiftKey,
      renderGeneration: editorStateRef.current.workspace.renderGeneration,
      sourceRevision: editorStateRef.current.workspace.sourceRevision
    }
    documentDragAnchorRef.current = anchor
    documentDragResolutionQueueRef.current = createDocumentDragResolutionQueue(anchor)
  }

  function handlePreviewPageDragMove(point: PreviewPagePointerPoint): void {
    if (sourceLensDraftRef.current || !documentIntelligence) {
      return
    }

    const anchor = documentDragAnchorRef.current
    if (!anchor) {
      return
    }

    const sourceState = editorStateRef.current
    if (
      sourceState.workspace.renderGeneration !== anchor.renderGeneration ||
      sourceState.workspace.sourceRevision !== anchor.sourceRevision
    ) {
      return
    }

    if (!isDocumentDragPastClickTolerance(anchor, point)) {
      return
    }

    selectionDoubleClickCandidateRef.current = null
    setIsDocumentDragSelectionActive(true)
    const requestId = ++documentDragRequestIdRef.current
    const queue = documentDragResolutionQueueRef.current
    if (!queue || queue.anchor !== anchor) return
    void enqueueResolvedDocumentDragSelection(queue, {
      sourceState,
      point,
      requestId,
      requireActiveDrag: true
    })
  }

  function handlePreviewPageDragEnd(point: PreviewPagePointerPoint): Promise<void> {
    if (sourceLensDraftRef.current || !documentIntelligence) {
      documentDragAnchorRef.current = null
      setIsDocumentDragSelectionActive(false)
      return Promise.resolve()
    }

    const anchor = documentDragAnchorRef.current
    const queue = documentDragResolutionQueueRef.current
    const requestId = ++documentDragRequestIdRef.current
    documentDragAnchorRef.current = null
    const sourceState = editorStateRef.current
    const pointerEndAction = createDocumentPointerEndAction({
      anchor,
      point,
      currentRenderGeneration: sourceState.workspace.renderGeneration,
      currentSourceRevision: sourceState.workspace.sourceRevision,
      hasSelectedSourceRange: Boolean(sourceState.selectedSourceRange)
    })

    if (pointerEndAction === 'click') {
      stopDocumentDragResolutionQueue(queue)
      setIsDocumentDragSelectionActive(false)
      handlePreviewPagePoint(point)
      return Promise.resolve()
    }

    if (pointerEndAction === 'shift-click') {
      selectionDoubleClickCandidateRef.current = null
      stopDocumentDragResolutionQueue(queue)
      setIsDocumentDragSelectionActive(false)
      handlePreviewPageShiftClick(point)
      return Promise.resolve()
    }

    if (!anchor || pointerEndAction === 'ignore') {
      selectionDoubleClickCandidateRef.current = null
      stopDocumentDragResolutionQueue(queue)
      setIsDocumentDragSelectionActive(false)
      return Promise.resolve()
    }

    const finalQueue = queue?.anchor === anchor
      ? queue
      : createDocumentDragResolutionQueue(anchor)
    selectionDoubleClickCandidateRef.current = null
    documentDragResolutionQueueRef.current = finalQueue
    return enqueueResolvedDocumentDragSelection(finalQueue, {
      sourceState,
      point,
      requestId,
      requireActiveDrag: false
    }).finally(() => {
      stopDocumentDragResolutionQueue(finalQueue)
      if (documentDragResolutionQueueRef.current === finalQueue) {
        setIsDocumentDragSelectionActive(false)
      }
    })
  }

  function handlePreviewPageDragCancel(): void {
    documentDragRequestIdRef.current += 1
    documentDragAnchorRef.current = null
    selectionDoubleClickCandidateRef.current = null
    stopDocumentDragResolutionQueue(documentDragResolutionQueueRef.current)
    setIsDocumentDragSelectionActive(false)
  }

  function enqueueResolvedDocumentDragSelection(
    queue: DocumentDragResolutionQueue,
    {
      sourceState,
      point,
      requestId,
      requireActiveDrag
    }: Omit<DocumentDragResolutionJob, 'resolve'>
  ): Promise<void> {
    if (queue.stopped) return Promise.resolve()

    return new Promise((resolve) => {
      queue.pendingJob?.resolve()
      queue.pendingJob = {
        sourceState,
        point,
        requestId,
        requireActiveDrag,
        resolve
      }
      void drainDocumentDragResolutionQueue(queue)
    })
  }

  async function drainDocumentDragResolutionQueue(
    queue: DocumentDragResolutionQueue
  ): Promise<void> {
    if (queue.running || queue.stopped) return
    queue.running = true
    try {
      while (!queue.stopped && queue.pendingJob) {
        const job = queue.pendingJob
        queue.pendingJob = null
        try {
          await applyResolvedDocumentDragSelection({
            queue,
            ...job
          })
        } finally {
          job.resolve()
        }
      }
    } finally {
      queue.running = false
    }
  }

  async function applyResolvedDocumentDragSelection({
    queue,
    sourceState,
    point,
    requestId,
    requireActiveDrag
  }: {
    queue: DocumentDragResolutionQueue
    sourceState: EditorState
    point: PreviewPagePointerPoint
    requestId: number
    requireActiveDrag: boolean
  }): Promise<void> {
    queue.anchorRangePromise ??= measureDocumentInteractionPromise(
      window.__tylinaDocumentInteractionPerformanceObserver,
      'drag-anchor-query',
      () => resolveSourceRangeForPagePoint(sourceState, queue.anchor, 'nearest')
    )
    if (
      !queue.lastFocusPoint ||
      !isSamePreviewPagePoint(queue.lastFocusPoint, point)
    ) {
      queue.lastFocusPoint = point
      queue.lastFocusRangePromise = measureDocumentInteractionPromise(
        window.__tylinaDocumentInteractionPerformanceObserver,
        'drag-focus-query',
        () => resolveSourceRangeForPagePoint(sourceState, point, 'nearest')
      )
    }
    try {
      const [anchorRange, focusRange] = await Promise.all([
        queue.anchorRangePromise,
        queue.lastFocusRangePromise
      ])
      if (!anchorRange || !focusRange || !documentIntelligence) {
        return
      }

      const selection = createDocumentDragPointerSelection({
        state: sourceState,
        anchorRange,
        focusRange
      })
      if (
        !selection ||
        !canApplyResolvedDocumentDragSelection({
          currentRequestId: documentDragRequestIdRef.current,
          lastAppliedRequestId: documentDragLastAppliedRequestIdRef.current,
          requestId,
          requireActiveDrag,
          hasActiveDrag: Boolean(documentDragAnchorRef.current)
        })
      ) {
        return
      }

      if (requireActiveDrag) {
        documentDragLastAppliedRequestIdRef.current = requestId
        recordRenderedOccurrencePreference(sourceState, focusRange, point)
        dispatchDocumentDragSelection({
          sourceState,
          selection,
          requestId,
          requireActiveDrag,
          apply: applyDocumentPointerSelectionPreview
        })
        return
      }

      const target = await measureDocumentInteractionPromise(
        window.__tylinaDocumentInteractionPerformanceObserver,
        'drag-selection-target-query',
        () => resolveDocumentPointerSelectionTarget({
          provider: documentIntelligence,
          state: sourceState,
          selection
        })
      )
      if (
        !target ||
        !canApplyResolvedDocumentDragSelection({
          currentRequestId: documentDragRequestIdRef.current,
          lastAppliedRequestId: documentDragLastAppliedRequestIdRef.current,
          requestId,
          requireActiveDrag,
          hasActiveDrag: Boolean(documentDragAnchorRef.current)
        })
      ) {
        return
      }

      documentDragLastAppliedRequestIdRef.current = requestId
      recordRenderedOccurrencePreference(sourceState, focusRange, point)
      dispatchDocumentDragSelection({
        sourceState,
        selection,
        requestId,
        requireActiveDrag,
        apply: (state, currentSelection) =>
          applyResolvedDocumentPointerSelection(state, currentSelection, target)
      })
    } catch {
      return
    }
  }

  function dispatchDocumentDragSelection({
    sourceState,
    selection,
    requestId,
    requireActiveDrag,
    apply
  }: {
    sourceState: EditorState
    selection: DocumentPointerSelection
    requestId: number
    requireActiveDrag: boolean
    apply(
      state: EditorState,
      selection: DocumentPointerSelection
    ): EditorState
  }): void {
    measureDocumentInteraction(
      window.__tylinaDocumentInteractionPerformanceObserver,
      'drag-selection-dispatch',
      () => setEditorState((currentState) => {
        if (
          currentState.workspace.renderGeneration !==
            sourceState.workspace.renderGeneration ||
          currentState.workspace.sourceRevision !==
            sourceState.workspace.sourceRevision ||
          documentDragLastAppliedRequestIdRef.current !== requestId ||
          (
            requireActiveDrag &&
            !documentDragAnchorRef.current
          ) ||
          (
            !requireActiveDrag &&
            documentDragRequestIdRef.current !== requestId
          )
        ) {
          return currentState
        }
        return apply(currentState, selection)
      })
    )
  }

  function handlePreviewPageShiftClick(point: PreviewPagePoint): void {
    const requestId = ++documentPointRequestIdRef.current
    const sourceState = editorStateRef.current

    void resolveSourceRangeForPagePoint(sourceState, point)
      .then(async (focusRange) => {
        if (
          !focusRange ||
          !documentIntelligence ||
          documentPointRequestIdRef.current !== requestId
        ) {
          return
        }

        const selection = createDocumentShiftClickPointerSelection({
          state: sourceState,
          focusRange
        })
        if (!selection) {
          return
        }
        const target = await resolveDocumentPointerSelectionTarget({
          provider: documentIntelligence,
          state: sourceState,
          selection
        })
        if (!target || documentPointRequestIdRef.current !== requestId) {
          return
        }

        recordRenderedOccurrencePreference(sourceState, focusRange, point)
        setEditorState((currentState) => {
          if (
            documentPointRequestIdRef.current !== requestId ||
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
          ) {
            return currentState
          }

          return applyResolvedDocumentPointerSelection(
            currentState,
            selection,
            target
          )
        })
      })
      .catch(() => undefined)
  }

  function handlePreviewPageDoubleClick(point: PreviewPagePoint): void {
    const selectionCandidate = consumeDocumentSelectionDoubleClickCandidate({
      candidate: selectionDoubleClickCandidateRef.current,
      state: editorStateRef.current,
      point,
      pointerSequenceId: documentPointerSequenceIdRef.current
    })
    selectionDoubleClickCandidateRef.current = null
    if (selectionCandidate) {
      documentPointRequestIdRef.current += 1
      const sourceState = editorStateRef.current
      recordRenderedOccurrencePreference(
        sourceState,
        selectionCandidate.selectedSourceRange,
        point
      )
      setEditorState((currentState) => {
        if (!isDocumentSelectionDoubleClickCandidateCurrent(
          selectionCandidate,
          currentState
        )) {
          return currentState
        }

        const selectedState = applySelectedSourceRange(
          currentState,
          selectionCandidate.selectedSourceRange
        )
        return applySelectedRenderedSelectionBoxes(
          selectedState,
          selectionCandidate.selectionBoxes
        )
      })
      onRequestDocumentSelectionActivation?.(
        selectionCandidate.selectedSourceRange
      )
      return
    }

    const requestId = ++documentPointRequestIdRef.current
    const sourceState = editorStateRef.current

    void resolveDocumentPointForPagePoint(
      sourceState,
      point,
      'exact',
      () => documentPointRequestIdRef.current === requestId
    )
      .then((resolution) => {
        const currentState = editorStateRef.current
        if (
          documentPointRequestIdRef.current !== requestId ||
          currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
          currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
        ) {
          return
        }
        if (!resolution || resolution.blocked) {
          onRequestDocumentSelectionActivation?.(null)
          return
        }

        const focusRange = resolution.range
        const target = resolution.target
        recordRenderedOccurrencePreference(sourceState, focusRange, point)
        onDocumentTargetResolved?.(target)
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
          ) {
            return currentState
          }

          if (target && target.kind !== 'text') {
            return applyDocumentPointTargetResolution(currentState, focusRange, target)
          }
          return applyDocumentDoubleClickSelection(
            currentState,
            focusRange,
            target?.textEditRange
          )
        })
        onRequestDocumentSelectionActivation?.(
          target && target.kind !== 'text' ? target.range : null
        )
      })
      .catch(() => {
        if (documentPointRequestIdRef.current === requestId) {
          onRequestDocumentSelectionActivation?.(null)
        }
      })
  }

  function handlePreviewPagePoint(point: PreviewPagePoint): void {
    renderedPositionPreferenceRef.current = null
    if (sourceLensDraftRef.current) {
      return
    }

    const requestId = ++documentPointRequestIdRef.current
    const sourceState = editorStateRef.current

    void resolveDocumentPointForPagePoint(
      sourceState,
      point,
      'nearest',
      () => documentPointRequestIdRef.current === requestId
    )
      .then((resolution) => {
        const resolvedState = editorStateRef.current
        if (
          documentPointRequestIdRef.current !== requestId ||
          resolvedState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
          resolvedState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
        ) {
          return
        }
        onDocumentTargetResolved?.(
          resolution && !resolution.blocked ? resolution.target : null
        )
        if (resolution && !resolution.blocked && resolution.target?.kind === 'text') {
          renderedPositionPreferenceRef.current = {
            workspaceRootPath: sourceState.workspace.rootPath,
            filePath: resolution.target.range.filePath,
            offset: resolution.target.range.start.offset,
            pageIndex: point.pageIndex,
            pagePoint: { ...point.pagePoint },
            renderGeneration: sourceState.workspace.renderGeneration,
            sourceRevision: sourceState.workspace.sourceRevision
          }
        }
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
          ) {
            return currentState
          }

          if (resolution?.blocked) {
            return currentState
          }

          if (!resolution) {
            const source =
              currentState.workspace.files[currentState.activeSourceFilePath]?.contents
            return source === ''
              ? applyDocumentBlankPointPlaceholderAnchor(currentState)
              : currentState
          }

          if (!resolution.target) {
            return currentState
          }

          return applyDocumentPointTargetResolution(
            currentState,
            resolution.range,
            resolution.target
          )
        })
      })
      .catch(() => undefined)
  }

  function recordRenderedOccurrencePreference(
    sourceState: EditorState,
    range: SourceRange,
    point: PreviewPagePoint
  ): void {
    const currentState = editorStateRef.current
    if (
      currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
      currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
    ) {
      return
    }

    renderedPositionPreferenceRef.current = {
      workspaceRootPath: sourceState.workspace.rootPath,
      filePath: range.filePath,
      offset: range.start.offset,
      pageIndex: point.pageIndex,
      pagePoint: { ...point.pagePoint },
      renderGeneration: sourceState.workspace.renderGeneration,
      sourceRevision: sourceState.workspace.sourceRevision
    }
  }

  async function handlePreviewPageFollowLink(point: PreviewPagePoint) {
    if (sourceLensDraftRef.current || !documentIntelligence) {
      return null
    }
    const sourceState = editorStateRef.current
    const target = await documentIntelligence.documentLinkTargetForHit({
      workspace: createEditorCompileWorkspace(sourceState),
      hit: createRenderedHitForPagePoint(sourceState, point)
    })
    const currentState = editorStateRef.current
    if (
      currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
      currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
    ) {
      return null
    }
    return target
  }

  function resolveSourceRangeForPagePoint(
    sourceState: EditorState,
    point: PreviewPagePoint,
    mode: RenderedHitResolutionMode = 'exact'
  ): Promise<SourceRange | null> {
    if (!documentIntelligence) {
      return Promise.resolve(null)
    }

    const hit = createRenderedHitForPagePoint(sourceState, {
      pageIndex: point.pageIndex,
      pagePoint: point.pagePoint
    })
    const allowedFilePaths = mode === 'nearest'
      ? createDocumentInteractableFilePaths(sourceState)
      : undefined

    return resolveHitWithProvider({
      provider: {
        resolveSourceRangeForHit(providerHit, resolutionMode, providerAllowedFilePaths) {
          return documentIntelligence.resolveSourceRangeForHit({
            workspace: createEditorCompileWorkspace(sourceState),
            hit: providerHit,
            mode: resolutionMode,
            ...(providerAllowedFilePaths
              ? { allowedFilePaths: [...providerAllowedFilePaths] }
              : {})
          })
        }
      },
      hit,
      mode,
      allowedFilePaths,
      currentRenderGeneration: sourceState.preview.snapshot.renderGeneration,
      currentSourceRevision: sourceState.preview.snapshot.sourceRevision
    }).then((resolution) => {
      if (resolution.status !== 'resolved') return null
      const projection =
        readActiveDocumentInlineMarkupSourceProjection(sourceState)
      if (!projection) return resolution.range
      const canonicalSource =
        sourceState.workspace.files[resolution.range.filePath]?.contents
      return canonicalSource === undefined
        ? null
        : restoreDocumentInlineMarkupSourceRange({
            projection,
            canonicalSource,
            range: resolution.range
          })
    })
  }

  async function resolveDocumentPointForPagePoint(
    sourceState: EditorState,
    point: PreviewPagePoint,
    mode: RenderedHitResolutionMode = 'nearest',
    shouldContinue: () => boolean = () => true
  ): Promise<
    | { blocked: true }
    | { blocked: false; range: SourceRange; target: DocumentTarget | null }
    | null
  > {
    const range = await resolveSourceRangeForPagePoint(sourceState, point, mode)
    if (!shouldContinue() || !range || !documentIntelligence) {
      return null
    }

    if (!canDocumentInteractWithSourceRange(sourceState, range)) {
      return { blocked: true }
    }

    const source = sourceState.workspace.files[range.filePath]?.contents
    if (source === undefined) {
      return null
    }
    const offset = range.start.offset < range.end.offset
      ? nextSourceOffset(source, range.start.offset)
      : range.start.offset
    const target = await documentIntelligence.documentTargetForSourceOffset({
      workspace: createWorkspaceProviderInput(sourceState.workspace),
      filePath: range.filePath,
      offset,
      context: {
        selectedStartOffset: range.start.offset,
        selectedEndOffset: range.end.offset,
        originStartOffset: null,
        originEndOffset: null,
        direction: 'right',
        intent: 'point'
      }
    })

    return shouldContinue() ? { blocked: false, range, target } : null
  }

  return {
    renderedPositionPreferenceRef,
    isDocumentDragSelectionActive,
    handlePreviewPageDragStart,
    handlePreviewPageDragMove,
    handlePreviewPageDragEnd,
    handlePreviewPageDragCancel,
    handlePreviewPageDoubleClick,
    handlePreviewPagePoint,
    handlePreviewPageFollowLink
  }
}

function isSamePreviewPagePoint(
  left: PreviewPagePoint,
  right: PreviewPagePoint
): boolean {
  return (
    left.pageIndex === right.pageIndex &&
    left.pagePoint.x === right.pagePoint.x &&
    left.pagePoint.y === right.pagePoint.y
  )
}

function advanceDocumentSelectionDoubleClickCandidate({
  candidate,
  state,
  point,
  pointerSequenceId,
  shiftKey
}: {
  candidate: DocumentSelectionDoubleClickCandidate | null
  state: EditorState
  point: PreviewPagePoint
  pointerSequenceId: number
  shiftKey: boolean
}): DocumentSelectionDoubleClickCandidate | null {
  if (shiftKey) {
    return null
  }

  if (
    candidate &&
    candidate.nextPointerSequenceId === pointerSequenceId &&
    isDocumentSelectionDoubleClickCandidateCurrent(candidate, state) &&
    isPreviewPagePointInsideSelectionBoxes(point, candidate.selectionBoxes)
  ) {
    return {
      ...candidate,
      readyPointerSequenceId: pointerSequenceId
    }
  }

  const selectedSourceRange = state.selectedSourceRange
  const selectionBoxes = state.selectedRenderedSelectionBoxes
  if (
    !selectedSourceRange ||
    selectedSourceRange.start.offset === selectedSourceRange.end.offset ||
    selectionBoxes.length === 0 ||
    !isPreviewPagePointInsideSelectionBoxes(point, selectionBoxes)
  ) {
    return null
  }

  return {
    selectedSourceRange: {
      filePath: selectedSourceRange.filePath,
      start: { ...selectedSourceRange.start },
      end: { ...selectedSourceRange.end }
    },
    selectionBoxes: selectionBoxes.map((box) => ({ ...box })),
    workspaceRootPath: state.workspace.rootPath,
    workspaceMainFilePath: state.workspace.mainFilePath,
    renderGeneration: state.workspace.renderGeneration,
    sourceRevision: state.workspace.sourceRevision,
    nextPointerSequenceId: pointerSequenceId + 1,
    readyPointerSequenceId: null
  }
}

function consumeDocumentSelectionDoubleClickCandidate({
  candidate,
  state,
  point,
  pointerSequenceId
}: {
  candidate: DocumentSelectionDoubleClickCandidate | null
  state: EditorState
  point: PreviewPagePoint
  pointerSequenceId: number
}): DocumentSelectionDoubleClickCandidate | null {
  return (
    candidate &&
    candidate.readyPointerSequenceId === pointerSequenceId &&
    isDocumentSelectionDoubleClickCandidateCurrent(candidate, state) &&
    isPreviewPagePointInsideSelectionBoxes(point, candidate.selectionBoxes)
  )
    ? candidate
    : null
}

function isDocumentSelectionDoubleClickCandidateCurrent(
  candidate: DocumentSelectionDoubleClickCandidate,
  state: EditorState
): boolean {
  return (
    state.workspace.rootPath === candidate.workspaceRootPath &&
    state.workspace.mainFilePath === candidate.workspaceMainFilePath &&
    state.workspace.renderGeneration === candidate.renderGeneration &&
    state.workspace.sourceRevision === candidate.sourceRevision &&
    canDocumentInteractWithSourceRange(state, candidate.selectedSourceRange)
  )
}

function isPreviewPagePointInsideSelectionBoxes(
  point: PreviewPagePoint,
  boxes: EditorState['selectedRenderedSelectionBoxes']
): boolean {
  return boxes.some((box) => (
    box.pageIndex === point.pageIndex &&
    box.x <= point.pagePoint.x &&
    point.pagePoint.x <= box.x + box.width &&
    box.y - box.height <= point.pagePoint.y &&
    point.pagePoint.y <= box.y
  ))
}
