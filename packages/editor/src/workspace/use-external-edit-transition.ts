import {
  createExternalEditTransitionPlan,
  type ExternalEditTransitionFrame,
  type WorkspaceState
} from '@tylina/document-intelligence'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction
} from 'react'

import type {
  RenderedSelectionBox,
  TylinaApi
} from '@tylina/editor-host/document-intelligence'
import type { ExternalEditAnimationMode } from '@tylina/editor-host/editor-settings'
import type { EditorCompileQueueRequest } from '../compile/flow'
import {
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createSourceRangeForSelection,
  type EditorState,
  type ExternalEditTransitionPreviewPatch
} from '../editor/state'
import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import { createExternalEditAnimationTiming } from './external-edit-animation-timing'

// Leave room for the 100ms focus-box extension before releasing the final feedback.
const FINAL_FRAME_MINIMUM_MS = 120
const TRANSITION_QUERY_TIMEOUT_MS = 1_500
const FOCUS_QUERY_TIMEOUT_MS = 500
const TYPING_MAX_ADVANCE_STRIDE = 8
// Includes semantic planning and slow/missing compile receipts. Animation must never own the preview indefinitely.
const TRANSITION_LIFETIME_MS = 10_000

type ExternalEditTransitionProvider = Pick<
  TylinaApi['documentIntelligence'],
  'documentNodes' | 'renderedSelectionBoxesForSourceRange'
>

interface ActiveTransition {
  id: number
  filePath: string
  baseWorkspace: WorkspaceState
  baseDraftFiles: Record<string, string>
  frames: ExternalEditTransitionFrame[]
  frameIndex: number
  startedAt: number
  frameStartedAt: number
  advanceStride: number
  durationMs: number
  targetFrameMs: number
  mode: Exclude<ExternalEditAnimationMode, 'off'>
}

interface PresentedTransitionFeedback {
  boxes: RenderedSelectionBox[]
  phase: ExternalEditTransitionPreviewPatch['phase'] | null
  revealKey: string | null
  motionKey: string | null
}

const EMPTY_PRESENTED_TRANSITION_FEEDBACK: PresentedTransitionFeedback = {
  boxes: [],
  phase: null,
  revealKey: null,
  motionKey: null
}

export interface ExternalEditTransitionController {
  active: boolean
  phase: ExternalEditTransitionPreviewPatch['phase'] | null
  focusBoxes: RenderedSelectionBox[]
  focusPageIndex: number | null
  focusMotionKey: string | null
  revealKey: string | null
  finish(): void
  applyExternalRefresh(
    currentState: EditorState,
    refreshedState: EditorState,
    changedPaths?: readonly string[] | null
  ): void
  handleCompileSettled(
    request: EditorCompileQueueRequest,
    outcome: 'presented' | 'failed'
  ): void
}

export function useExternalEditTransition({
  provider,
  mode,
  editorState,
  editorStateRef,
  setEditorState,
  replaceEditorState
}: {
  provider: ExternalEditTransitionProvider | undefined
  mode: ExternalEditAnimationMode
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  replaceEditorState(state: EditorState, options?: { history: 'external' }): void
}): ExternalEditTransitionController {
  const nextSessionIdRef = useRef(0)
  const activeTransitionRef = useRef<ActiveTransition | null>(null)
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [presentedFeedback, setPresentedFeedback] =
    useState<PresentedTransitionFeedback>(
      EMPTY_PRESENTED_TRANSITION_FEEDBACK
    )

  const cancelAdvanceTimer = useCallback((): void => {
    if (advanceTimerRef.current !== null) {
      clearTimeout(advanceTimerRef.current)
      advanceTimerRef.current = null
    }
  }, [])

  const finishTransition = useCallback((sessionId?: number): void => {
    // Planning owns a session before it has produced an ActiveTransition.
    if (sessionId !== undefined && nextSessionIdRef.current !== sessionId) return
    nextSessionIdRef.current += 1
    cancelAdvanceTimer()
    activeTransitionRef.current = null
    setPresentedFeedback(EMPTY_PRESENTED_TRANSITION_FEEDBACK)
    setEditorState((current) => {
      if (
        !current.externalEditTransition ||
        (sessionId !== undefined &&
          current.externalEditTransition.sessionId !== sessionId)
      ) {
        return current
      }
      return {
        ...current,
        externalEditTransition: null,
        compileError: null
      }
    })
  }, [cancelAdvanceTimer, setEditorState])

  const setTransitionFrame = useCallback((
    transition: ActiveTransition,
    frameIndex: number
  ): void => {
    const frame = transition.frames[frameIndex]
    if (!frame) {
      finishTransition(transition.id)
      return
    }
    transition.frameIndex = frameIndex
    const commitFrame = (): void => {
      transition.frameStartedAt = performance.now()
      const draftFiles = {
        ...transition.baseDraftFiles,
        [transition.filePath]: frame.source
      }
      setEditorState((current) => {
        const patch = current.externalEditTransition
        if (!patch || patch.sessionId !== transition.id) return current
        return {
          ...current,
          externalEditTransition: {
            ...patch,
            draftRevision: patch.draftRevision + 1,
            phaseIndex: frameIndex,
            phaseCount: transition.frames.length,
            phase: frame.kind,
            typing: frame.typing === true,
            draftFiles,
            focusKind: frame.focus.kind,
            focusPreview: frame.focus.preview,
            focusRange: createSourceRangeForSelection({
              source: frame.source,
              mainFilePath: transition.filePath,
              selection: {
                start: frame.focus.startOffset,
                end: frame.focus.endOffset
              }
            })!
          },
          compileError: null
        }
      })
    }
    if (frame.kind !== 'remove' || !frame.previousFocus || !provider) {
      commitFrame()
      return
    }

    const previousFocus = frame.previousFocus
    const previousSource = frameIndex === 0
      ? transition.baseDraftFiles[transition.filePath]!
      : transition.frames[frameIndex - 1]!.source
    void resolveWithin(provider.renderedSelectionBoxesForSourceRange({
      workspace: createTransitionWorkspace(
        transition.baseWorkspace,
        transition.filePath,
        previousSource
      ),
      filePath: transition.filePath,
      startOffset: previousFocus.startOffset,
      endOffset: previousFocus.endOffset
    }), FOCUS_QUERY_TIMEOUT_MS, []).then((boxes) => {
      const active = activeTransitionRef.current
      if (active?.id !== transition.id || active.frameIndex !== frameIndex) return
      if (boxes.length) setPresentedFeedback({
        boxes,
        phase: 'remove',
        motionKey: null,
        revealKey: `external-edit:${transition.id}:${frameIndex}:departing`
      })
      commitFrame()
    }).catch(() => {
      if (activeTransitionRef.current?.id === transition.id) commitFrame()
    })
  }, [finishTransition, provider, setEditorState])

  const applyExternalRefresh = useCallback((
    currentState: EditorState,
    refreshedState: EditorState,
    changedPaths: readonly string[] | null = null
  ): void => {
    const active = activeTransitionRef.current
    const patch = currentState.externalEditTransition
    if (active && patch?.sessionId === active.id && mode !== 'off' &&
      currentState.mode === refreshedState.mode &&
      currentState.activeSourceFilePath === refreshedState.activeSourceFilePath &&
      hasIdenticalTransitionSources(currentState.workspace, refreshedState.workspace)) {
      // An export or resource update is a separate canonical transaction. Keep the
      // planned source frames, compiling them against the newly published resources.
      cancelAdvanceTimer()
      active.baseWorkspace = refreshedState.workspace
      replaceEditorState(discardExternalRefreshTransientPreviews(refreshedState), { history: 'external' })
      setEditorState((current) => ({ ...current, externalEditTransition: {
        ...patch, draftRevision: patch.draftRevision + 1
      } }))
      return
    }
    cancelAdvanceTimer()
    nextSessionIdRef.current += 1
    const sessionId = nextSessionIdRef.current
    activeTransitionRef.current = null

    const filePath = selectExternalEditTransitionFile({
      currentState,
      refreshedState,
      changedPaths
    })
    const beforeSource = currentState.workspace.files[filePath]?.contents
    const afterSource = refreshedState.workspace.files[filePath]?.contents
    const canAnimate =
      mode !== 'off' &&
      provider &&
      !prefersReducedMotion() &&
      currentState.preview.kind === 'typst' &&
      currentState.mode !== 'source' &&
      currentState.workspace.rootPath === refreshedState.workspace.rootPath &&
      beforeSource !== undefined &&
      afterSource !== undefined &&
      beforeSource !== afterSource &&
      !hasBlockingExternalEditTransientPreview(currentState)
    const canonicalRefreshedState =
      discardExternalRefreshTransientPreviews(refreshedState)

    if (!canAnimate || !provider || beforeSource === undefined || afterSource === undefined) {
      setPresentedFeedback(EMPTY_PRESENTED_TRANSITION_FEEDBACK)
      replaceEditorState(canonicalRefreshedState, { history: 'external' })
      return
    }

    const baseDraftFiles = { [filePath]: beforeSource }
    replaceEditorState(canonicalRefreshedState, { history: 'external' })
    setEditorState((current) => {
      if (
        current.workspace.rootPath !== refreshedState.workspace.rootPath ||
        current.workspace.files[filePath]?.contents !== afterSource
      ) {
        return current
      }
      const preparingRange = createSourceRangeForSelection({
        source: beforeSource,
        mainFilePath: filePath,
        selection: { start: 0, end: 0 }
      })!
      return {
        ...current,
        activeEditingSurface: 'document',
        sourceLensPreview: null,
        preamblePreview: null,
        sourceComposition: null,
        documentNodeDragPreview: null,
        documentComposition: null,
        documentAnchor: null,
        externalEditTransition: {
          kind: 'external-edit-transition-preview',
          sessionId,
          draftRevision: 0,
          phaseIndex: 0,
          phaseCount: 0,
          phase: 'preparing',
          typing: false,
          filePath,
          draftFiles: baseDraftFiles,
          focusKind: 'code',
          focusPreview: '',
          focusRange: preparingRange,
          originalCompileStatus:
            currentState.compileStatus === 'success'
              ? 'success'
              : currentState.preview.kind === 'typst'
                ? 'idle'
                : currentState.compileStatus
        },
        selectedSourceRange: null,
        selectionLadderStack: [],
        documentStructureSelectionReturnTarget: null,
        documentInvisibleSourceTarget: null,
        documentProviderCoarseTarget: null,
        documentSelectionAnchorOffset: null,
        documentSelectionFocusOffset: null,
        selectedRenderedPositions: [],
        selectedRenderedSelectionBoxes: [],
        compileError: null
      }
    })

    const beforeWorkspace = createTransitionWorkspace(
      currentState.workspace,
      filePath,
      beforeSource
    )
    const afterWorkspace = createTransitionWorkspace(
      refreshedState.workspace,
      filePath,
      afterSource
    )
    void resolveWithin(Promise.all([
      provider.documentNodes({ workspace: beforeWorkspace, filePath }),
      provider.documentNodes({ workspace: afterWorkspace, filePath })
    ]), TRANSITION_QUERY_TIMEOUT_MS).then(([beforeNodes, afterNodes]) => {
      if (nextSessionIdRef.current !== sessionId) return
      const plan = createExternalEditTransitionPlan({
        beforeSource,
        afterSource,
        beforeNodes,
        afterNodes,
        additionStyle: mode === 'adaptive' ? 'typing' : 'node'
      })
      if (plan.frames.length === 0) {
        finishTransition(sessionId)
        return
      }
      const timing = createExternalEditAnimationTiming({
        changedSourceUnits: plan.changedSourceUnits,
        frameCount: plan.frames.length
      })
      const transition: ActiveTransition = {
        id: sessionId,
        filePath,
        baseWorkspace: currentState.workspace,
        baseDraftFiles,
        frames: plan.frames,
        frameIndex: -1,
        startedAt: performance.now(),
        frameStartedAt: performance.now(),
        advanceStride: 1,
        durationMs: timing.durationMs,
        targetFrameMs: timing.targetFrameMs,
        mode
      }
      activeTransitionRef.current = transition
      setTransitionFrame(transition, 0)
    }).catch((error) => {
      console.error('External edit transition planning failed', error)
      finishTransition(sessionId)
    })
  }, [
    cancelAdvanceTimer,
    mode,
    finishTransition,
    provider,
    replaceEditorState,
    setEditorState,
    setTransitionFrame
  ])

  const handleCompileSettled = useCallback((
    request: EditorCompileQueueRequest,
    outcome: 'presented' | 'failed'
  ): void => {
    const transition = activeTransitionRef.current
    const state = editorStateRef.current
    const patch = state.externalEditTransition
    if (
      !transition ||
      !patch ||
      patch.sessionId !== transition.id ||
      request.requestKey !== createEditorCompileRequestKey(state)
    ) {
      return
    }

    const currentFrame = transition.frames[transition.frameIndex]
    const frameIndex = transition.frameIndex
    const draftRevision = patch.draftRevision
    const isCurrentFrame = (): boolean =>
      activeTransitionRef.current?.id === transition.id &&
      activeTransitionRef.current.frameIndex === frameIndex &&
      editorStateRef.current.externalEditTransition?.sessionId === transition.id &&
      editorStateRef.current.externalEditTransition.draftRevision === draftRevision
    const resolveAdvanceStride = (): number => {
      if (
        transition.mode !== 'adaptive' ||
        !currentFrame?.typing
      ) {
        return 1
      }
      const frameLatency = Math.max(
        0,
        performance.now() - transition.frameStartedAt
      )
      const measuredStride = outcome === 'failed'
        ? Math.max(2, transition.advanceStride * 2)
        : Math.max(1, Math.ceil(frameLatency / transition.targetFrameMs))
      transition.advanceStride = Math.min(
        TYPING_MAX_ADVANCE_STRIDE,
        measuredStride
      )
      return transition.advanceStride
    }
    const advance = (): void => {
      if (!isCurrentFrame()) return
      if (transition.frameIndex >= transition.frames.length - 1) {
        finishTransition(transition.id)
      } else {
        const nextFrameIndex = Math.min(
          transition.frames.length - 1,
          transition.frameIndex + resolveAdvanceStride()
        )
        setTransitionFrame(transition, nextFrameIndex)
      }
    }
    const scheduleAdvance = (): void => {
      // A late mapping must not advance a newer frame, resource revision or edit session.
      if (!isCurrentFrame()) return
      const isLastFrame = transition.frameIndex === transition.frames.length - 1
      if (transition.mode === 'adaptive' && currentFrame?.typing) {
        const frameLatency = Math.max(
          0,
          performance.now() - transition.frameStartedAt
        )
        const delay = outcome === 'failed' ? 0 : Math.max(
          isLastFrame ? FINAL_FRAME_MINIMUM_MS : 0, transition.targetFrameMs - frameLatency
        )
        cancelAdvanceTimer()
        advanceTimerRef.current = setTimeout(advance, delay)
        return
      }
      const targetTime = transition.startedAt +
        transition.durationMs *
          (transition.frameIndex + 1) /
          transition.frames.length
      const minimumDelay = isLastFrame ? FINAL_FRAME_MINIMUM_MS : 0
      const delay = Math.max(minimumDelay, targetTime - performance.now())
      cancelAdvanceTimer()
      advanceTimerRef.current = setTimeout(advance, delay)
    }

    if (outcome === 'failed' || patch.phase === 'remove' || !provider) {
      scheduleAdvance()
      return
    }

    const workspace = createEditorCompileWorkspace(state)
    void resolveWithin(provider.renderedSelectionBoxesForSourceRange({
      workspace,
      filePath: patch.focusRange.filePath,
      startOffset: patch.focusRange.start.offset,
      endOffset: patch.focusRange.end.offset
    }), FOCUS_QUERY_TIMEOUT_MS, []).then((boxes) => {
      const active = activeTransitionRef.current
      const currentPatch = editorStateRef.current.externalEditTransition
      if (
        active?.id !== transition.id ||
        active.frameIndex !== frameIndex ||
        currentPatch?.draftRevision !== draftRevision
      ) return
      if (boxes.length) setPresentedFeedback({
        boxes,
        phase: currentPatch.phase,
        // Typing checkpoints extend one AST-backed source node; a new node must not inherit its motion.
        motionKey: currentFrame?.typing && currentPatch.phase === 'add'
          ? JSON.stringify([transition.id, currentPatch.filePath, currentPatch.focusRange.start.offset])
          : null,
        revealKey:
          `external-edit:${transition.id}:${frameIndex}:${draftRevision}`
      })
    }).catch(() => undefined).finally(scheduleAdvance)
  }, [
    cancelAdvanceTimer,
    editorStateRef,
    finishTransition,
    provider,
    setTransitionFrame
  ])

  useEffect(() => {
    if (mode === 'off' && editorState.externalEditTransition) {
      finishTransition(editorState.externalEditTransition.sessionId)
    }
  }, [editorState.externalEditTransition, finishTransition, mode])

  const sessionId = editorState.externalEditTransition?.sessionId
  useEffect(() => {
    if (sessionId === undefined) {
      // User input, history or navigation can discard the preview through the canonical editor reducer.
      finishTransition()
      return
    }
    const deadline = Date.now() + TRANSITION_LIFETIME_MS
    const expire = () => finishTransition(sessionId)
    const check = () => { if (Date.now() >= deadline) expire() }
    const timer = setTimeout(expire, TRANSITION_LIFETIME_MS)
    // Background tabs may suspend timers; check the wall-clock deadline when they become visible again.
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      clearTimeout(timer); document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check)
    }
  }, [sessionId, finishTransition])

  useEffect(() => () => {
    nextSessionIdRef.current += 1
    cancelAdvanceTimer()
  }, [cancelAdvanceTimer])

  const feedback = editorState.externalEditTransition ? presentedFeedback : EMPTY_PRESENTED_TRANSITION_FEEDBACK
  return {
    active: editorState.externalEditTransition !== null,
    phase: feedback.boxes.length > 0
      ? feedback.phase
      : editorState.externalEditTransition?.phase ?? null,
    focusBoxes: feedback.boxes,
    focusPageIndex: resolveExternalEditFocusPageIndex(feedback.boxes),
    focusMotionKey: feedback.motionKey,
    revealKey: feedback.revealKey,
    finish: () => finishTransition(),
    applyExternalRefresh,
    handleCompileSettled
  }
}

export function resolveExternalEditFocusPageIndex(
  boxes: readonly RenderedSelectionBox[]
): number | null {
  let pageIndex: number | null = null
  for (const box of boxes) {
    pageIndex = pageIndex === null
      ? box.pageIndex
      : Math.max(pageIndex, box.pageIndex)
  }
  return pageIndex
}

function discardExternalRefreshTransientPreviews(state: EditorState): EditorState {
  return {
    ...state,
    sourceLensPreview: null,
    preamblePreview: null,
    sourceComposition: null,
    documentNodeDragPreview: null,
    documentComposition: null,
    documentAnchor: null,
    externalEditTransition: null,
    compileError: null
  }
}

function hasIdenticalTransitionSources(before: WorkspaceState, after: WorkspaceState): boolean {
  return before.rootPath === after.rootPath && before.mainFilePath === after.mainFilePath &&
    Object.keys(before.files).length === Object.keys(after.files).length &&
    Object.entries(before.files).every(([path, file]) => after.files[path]?.contents === file.contents)
}

function hasBlockingExternalEditTransientPreview(state: EditorState): boolean {
  return Boolean(
    state.sourceLensPreview ||
    state.preamblePreview ||
    state.sourceComposition ||
    state.documentNodeDragPreview ||
    state.documentComposition
  )
}

function createTransitionWorkspace(
  workspace: WorkspaceState,
  filePath: string,
  source: string
): WorkspaceState {
  return {
    ...workspace,
    files: {
      ...workspace.files,
      [filePath]: { path: filePath, contents: source }
    }
  }
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function selectExternalEditTransitionFile({
  currentState,
  refreshedState,
  changedPaths
}: {
  currentState: EditorState
  refreshedState: EditorState
  changedPaths: readonly string[] | null
}): string {
  const changedPathKeys = new Set(
    (changedPaths ?? []).map((path) => createWorkspacePathKey(path))
  )
  const candidates = Object.keys(refreshedState.workspace.files)
    .filter((path) =>
      path.endsWith('.typ') &&
      currentState.workspace.files[path] !== undefined &&
      currentState.workspace.files[path]?.contents !==
        refreshedState.workspace.files[path]?.contents
    )
    .sort((left, right) =>
      scoreTransitionFile(right, changedPathKeys, refreshedState) -
        scoreTransitionFile(left, changedPathKeys, refreshedState) ||
      left.localeCompare(right, 'en')
    )
  return candidates[0] ?? refreshedState.workspace.mainFilePath
}

function scoreTransitionFile(
  filePath: string,
  changedPathKeys: ReadonlySet<string>,
  state: EditorState
): number {
  return (
    (changedPathKeys.has(createWorkspacePathKey(filePath)) ? 4 : 0) +
    (filePath === state.workspace.mainFilePath ? 2 : 0) +
    (filePath === state.activeSourceFilePath ? 1 : 0)
  )
}

function resolveWithin<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutValue?: T
): Promise<T> {
  const hasTimeoutValue = arguments.length >= 3
  return new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      if (hasTimeoutValue) {
        resolve(timeoutValue as T)
      } else {
        reject(new Error('External edit transition query timed out'))
      }
    }, timeoutMs)
    promise.then(
      (value) => {
        window.clearTimeout(timeoutId)
        resolve(value)
      },
      (error) => {
        window.clearTimeout(timeoutId)
        reject(error)
      }
    )
  })
}
