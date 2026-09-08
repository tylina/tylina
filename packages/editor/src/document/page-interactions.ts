import { useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import {
  resolveSourceRangeForHit as resolveHitWithProvider,
  type DocumentTarget,
  type RenderedHitResolutionMode,
  type SourceRange
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentDoubleClickSelection,
  applyDocumentEmptySourcePlaceholderAnchor,
  applyDocumentPointTargetResolution,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  canApplyResolvedDocumentDragSelection,
  canResolveDocumentCompileTarget,
  createDocumentInteractableFilePaths,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createRenderedHitForPagePoint,
  restoreDocumentCompileSourceRange,
  type EditorState
} from '../editor/state'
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
import { resolveDocumentPointTarget } from './document-point-target-resolution'
import { advanceDocumentSelectionDoubleClickCandidate, consumeDocumentSelectionDoubleClickCandidate,
  isDocumentSelectionDoubleClickCandidateCurrent, type DocumentSelectionDoubleClickCandidate } from './selection-double-click'
import type { DocumentCommandQueue } from './document-command-queue'

type DocumentPageHitProvider = Pick<
  TylinaApi['documentIntelligence'],
  | 'resolveSourceRangeForHit'
  | 'documentLinkTargetForHit'
  | 'documentTargetForHit'
  | 'documentTargetForSourceOffset'
>

interface DocumentDragAnchor extends PreviewPagePointerPoint {
  renderGeneration: number
  sourceRevision: number
  compileRequestKey: string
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
  setEditorState: publishEditorState,
  sourceLensDraftRef,
  onDocumentTargetResolved,
  onRequestDocumentSelectionActivation,
  commandQueue
}: {
  documentIntelligence: DocumentPageHitProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceLensDraftRef: MutableRefObject<unknown | null>
  onDocumentTargetResolved?(target: DocumentTarget | null): void
  onRequestDocumentSelectionActivation?(range: SourceRange | null): void
  commandQueue?: DocumentCommandQueue
}): DocumentPageInteractions {
  function setEditorState(update: SetStateAction<EditorState>): void {
    const state = editorStateRef.current
    const next = typeof update === 'function' ? update(state) : update
    if (next === state) return
    editorStateRef.current = next
    publishEditorState(next)
  }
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
    if (
      sourceLensDraftRef.current ||
      !canResolveDocumentCompileTarget(editorStateRef.current)
    ) {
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
    documentDragRequestIdRef.current += 1
    documentDragLastAppliedRequestIdRef.current = 0
    setIsDocumentDragSelectionActive(false)
    const anchor = {
      pageIndex,
      pagePoint,
      clientPoint,
      shiftKey,
      renderGeneration: editorStateRef.current.workspace.renderGeneration,
      sourceRevision: editorStateRef.current.workspace.sourceRevision,
      compileRequestKey: createEditorCompileRequestKey(editorStateRef.current)
    }
    documentDragAnchorRef.current = anchor
    documentDragResolutionQueueRef.current = createDocumentDragResolutionQueue(anchor)
  }

  function handlePreviewPageDragMove(point: PreviewPagePointerPoint): void {
    if (
      sourceLensDraftRef.current ||
      !documentIntelligence ||
      !canResolveDocumentCompileTarget(editorStateRef.current)
    ) {
      return
    }

    const anchor = documentDragAnchorRef.current
    if (!anchor) {
      return
    }

    const sourceState = editorStateRef.current
    if (
      sourceState.workspace.renderGeneration !== anchor.renderGeneration ||
      sourceState.workspace.sourceRevision !== anchor.sourceRevision ||
      createEditorCompileRequestKey(sourceState) !== anchor.compileRequestKey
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

  function handlePreviewPageDragEnd(
    point: PreviewPagePointerPoint,
    anchor: DocumentDragAnchor | null,
    queue: DocumentDragResolutionQueue | null,
    isCurrent = () => true
  ): Promise<void> {
    if (!isCurrent()) { stopDocumentDragResolutionQueue(queue); return Promise.resolve() }
    if (
      sourceLensDraftRef.current ||
      !documentIntelligence ||
      !canResolveDocumentCompileTarget(editorStateRef.current)
    ) {
      documentDragAnchorRef.current = null
      setIsDocumentDragSelectionActive(false)
      return Promise.resolve()
    }

    const requestId = ++documentDragRequestIdRef.current
    const sourceState = editorStateRef.current
    if (
      anchor &&
      createEditorCompileRequestKey(sourceState) !== anchor.compileRequestKey
    ) {
      selectionDoubleClickCandidateRef.current = null
      stopDocumentDragResolutionQueue(queue)
      setIsDocumentDragSelectionActive(false)
      return Promise.resolve()
    }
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
      return handlePreviewPagePoint(point, isCurrent)
    }

    if (pointerEndAction === 'shift-click') {
      selectionDoubleClickCandidateRef.current = null
      stopDocumentDragResolutionQueue(queue)
      setIsDocumentDragSelectionActive(false)
      return handlePreviewPageShiftClick(point)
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
          createEditorCompileRequestKey(currentState) !==
            createEditorCompileRequestKey(sourceState) ||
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

  function handlePreviewPageShiftClick(point: PreviewPagePoint): Promise<void> {
    const requestId = ++documentPointRequestIdRef.current
    const sourceState = editorStateRef.current
    const sourceRequestKey = createEditorCompileRequestKey(sourceState)

    return resolveSourceRangeForPagePoint(sourceState, point)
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
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision ||
            createEditorCompileRequestKey(currentState) !== sourceRequestKey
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

  async function handlePreviewPageDoubleClick(point: PreviewPagePoint, isCurrent = () => true): Promise<void> {
    if (!isCurrent()) return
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
    const sourceRequestKey = createEditorCompileRequestKey(sourceState)

    return resolveDocumentPointTarget({
      provider: documentIntelligence,
      state: sourceState,
      point,
      mode: 'exact',
      shouldContinue: () => isCurrent() && documentPointRequestIdRef.current === requestId
    })
      .then((resolution) => {
        const currentState = editorStateRef.current
        if (
          !isCurrent() || documentPointRequestIdRef.current !== requestId ||
          currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
          currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision ||
          createEditorCompileRequestKey(currentState) !== sourceRequestKey
        ) {
          return
        }
        if (!resolution || resolution.blocked) {
          onRequestDocumentSelectionActivation?.(null)
          return
        }

        const focusRange = resolution.hitRange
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

          if (target.kind !== 'text') {
            return applyDocumentPointTargetResolution(currentState, focusRange, target)
          }
          return applyDocumentDoubleClickSelection(
            currentState,
            focusRange,
            target?.textEditRange
          )
        })
        onRequestDocumentSelectionActivation?.(
          target.kind !== 'text' ? target.range : null
        )
      })
      .catch(() => {
        if (isCurrent() && documentPointRequestIdRef.current === requestId) {
          onRequestDocumentSelectionActivation?.(null)
        }
      })
  }

  async function handlePreviewPagePoint(point: PreviewPagePoint, isCurrent = () => true): Promise<void> {
    if (!isCurrent()) return
    renderedPositionPreferenceRef.current = null
    if (sourceLensDraftRef.current) {
      return
    }

    const requestId = ++documentPointRequestIdRef.current
    const sourceState = editorStateRef.current
    const sourceRequestKey = createEditorCompileRequestKey(sourceState)

    return resolveDocumentPointTarget({
      provider: documentIntelligence,
      state: sourceState,
      point,
      mode: 'nearest',
      shouldContinue: () => isCurrent() && documentPointRequestIdRef.current === requestId
    })
      .then((resolution) => {
        const resolvedState = editorStateRef.current
        if (
          !isCurrent() || documentPointRequestIdRef.current !== requestId ||
          resolvedState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
          resolvedState.workspace.sourceRevision !== sourceState.workspace.sourceRevision ||
          createEditorCompileRequestKey(resolvedState) !== sourceRequestKey
        ) {
          return
        }
        if (resolution && !resolution.blocked) {
          onDocumentTargetResolved?.(resolution.target)
        }
        if (resolution && !resolution.blocked) {
          recordRenderedOccurrencePreference(
            sourceState,
            resolution.target.kind === 'text'
              ? resolution.target.range
              : resolution.hitRange,
            point
          )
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
              ? applyDocumentEmptySourcePlaceholderAnchor(currentState)
              : currentState
          }

          return applyDocumentPointTargetResolution(
            currentState,
            resolution.hitRange,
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
      currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision ||
      createEditorCompileRequestKey(currentState) !==
        createEditorCompileRequestKey(sourceState)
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
    if (
      sourceLensDraftRef.current ||
      !documentIntelligence ||
      !canResolveDocumentCompileTarget(editorStateRef.current)
    ) {
      return null
    }
    const sourceState = editorStateRef.current
    const sourceRequestKey = createEditorCompileRequestKey(sourceState)
    const workspace = createEditorCompileWorkspace(sourceState)
    const hit = createRenderedHitForPagePoint(sourceState, point)
    if (
      hit.renderGeneration !== workspace.renderGeneration ||
      hit.sourceRevision !== workspace.sourceRevision
    ) {
      return null
    }
    const target = await documentIntelligence.documentLinkTargetForHit({
      workspace,
      hit
    })
    const currentState = editorStateRef.current
    if (
      currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
      currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision ||
      createEditorCompileRequestKey(currentState) !== sourceRequestKey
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
    if (!documentIntelligence || !canResolveDocumentCompileTarget(sourceState)) {
      return Promise.resolve(null)
    }

    const hit = createRenderedHitForPagePoint(sourceState, {
      pageIndex: point.pageIndex,
      pagePoint: point.pagePoint
    })
    const allowedFilePaths = createDocumentInteractableFilePaths(sourceState)
    const workspace = createEditorCompileWorkspace(sourceState)

    return resolveHitWithProvider({
      provider: {
        resolveSourceRangeForHit(providerHit, resolutionMode, providerAllowedFilePaths) {
          return documentIntelligence.resolveSourceRangeForHit({
            workspace,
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
      currentRenderGeneration: workspace.renderGeneration,
      currentSourceRevision: workspace.sourceRevision
    }).then((resolution) => {
      if (resolution.status !== 'resolved') return null
      return restoreDocumentCompileSourceRange(sourceState, resolution.range)
    })
  }

  return {
    renderedPositionPreferenceRef,
    isDocumentDragSelectionActive,
    handlePreviewPageDragStart,
    handlePreviewPageDragMove,
    handlePreviewPageDragEnd: (point) => {
      // Capture this gesture at pointerup. Reading the live anchor when a queued
      // command runs would consume a later gesture and leave its click inert.
      const anchor = documentDragAnchorRef.current
      const queue = documentDragResolutionQueueRef.current
      documentDragAnchorRef.current = null
      const pointerAction = createDocumentPointerEndAction({
        anchor, point,
        currentRenderGeneration: editorStateRef.current.workspace.renderGeneration,
        currentSourceRevision: editorStateRef.current.workspace.sourceRevision,
        hasSelectedSourceRange: Boolean(editorStateRef.current.selectedSourceRange)
      })
      const run = (isCurrent = () => true) => handlePreviewPageDragEnd(point, anchor, queue, isCurrent)
      return commandQueue
        ? commandQueue.run(run, pointerAction === 'click' ? 'pointer' : undefined)
          .catch(() => { stopDocumentDragResolutionQueue(queue) })
        : run()
    },
    handlePreviewPageDragCancel,
    handlePreviewPageDoubleClick: (point) => { void (commandQueue
      ? commandQueue.run((isCurrent) => handlePreviewPageDoubleClick(point, isCurrent), 'pointer').catch(() => undefined)
      : handlePreviewPageDoubleClick(point)) },
    handlePreviewPagePoint: (point) => { void (commandQueue
      ? commandQueue.run((isCurrent) => handlePreviewPagePoint(point, isCurrent), 'pointer').catch(() => undefined)
      : handlePreviewPagePoint(point)) },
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
