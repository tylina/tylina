import { useCallback, useEffect, useRef, useState } from 'react'
import { useLatestInspection } from '../async/latest-inspection'
import type { RefObject } from 'react'
import type { DocumentContext, SourceRange } from '@tylina/document-intelligence'

import type { TylinaApi, RenderedSelectionBox } from '@tylina/editor-host/document-intelligence'
import type { DocumentBlockControlMode } from '@tylina/editor-host/editor-settings'
import {
  canDocumentInteractWithSourceRange,
  createEditorCompileRequestKey,
  createWorkspaceProviderInput,
  type EditorState
} from '../editor/state'
import type { PreviewPagePoint } from './preview-pane'
import { resolveDocumentPointTarget } from './document-point-target-resolution'

const HOVER_DWELL_MS = 500

export interface DocumentContextChromeTarget {
  activation: 'caret' | 'hover' | 'selection'
  context: DocumentContext
  triggerRange: SourceRange
  sourceRevision: number
  renderGeneration: number
  boxes: RenderedSelectionBox[]
}

export type DocumentSelectionInspectionSuspension = 'drag' | 'inline-edit'

type ContextApi = Pick<
  TylinaApi['documentIntelligence'],
  | 'documentTargetForHit'
  | 'inspectDocumentContext'
  | 'renderedSelectionBoxesForSourceRange'
>

export function useDocumentContextChrome({
  api,
  state,
  stateRef,
  mode = 'caret',
  selectionInspectionSuspension = null
}: {
  api: ContextApi | undefined
  state: EditorState
  stateRef: RefObject<EditorState>
  mode?: DocumentBlockControlMode
  selectionInspectionSuspension?: DocumentSelectionInspectionSuspension | null
}) {
  const schedule = useLatestInspection(api, state.workspace.rootPath, state.workspace.mainFilePath)
  const [hoverTarget, setHoverTarget] = useState<DocumentContextChromeTarget | null>(null)
  const [caretTarget, setCaretTarget] = useState<DocumentContextChromeTarget | null>(null)
  const [selectionContext, setSelectionContext] = useState<DocumentContext | null>(null)
  const hoverTargetRef = useRef<DocumentContextChromeTarget | null>(null)
  const hoverRequestIdRef = useRef(0)
  const hoverDwellTimerRef = useRef<number | null>(null)
  const pendingHoverInspectionRef = useRef<{
    hit: PreviewPagePoint
    requestId: number
  } | null>(null)
  const hoverInspectionRunningRef = useRef(false)
  const preserveSelectionContextRef = useRef(false)

  const cancelHoverDwell = useCallback((): void => {
    if (hoverDwellTimerRef.current === null) return
    window.clearTimeout(hoverDwellTimerRef.current)
    hoverDwellTimerRef.current = null
  }, [])

  const clearHover = useCallback((): void => {
    cancelHoverDwell()
    hoverRequestIdRef.current += 1
    pendingHoverInspectionRef.current = null
    hoverTargetRef.current = null
    setHoverTarget(null)
  }, [cancelHoverDwell])

  const inspectHoverTarget = useCallback(async (
    hit: PreviewPagePoint,
    requestId: number
  ): Promise<void> => {
    if (!api) return
    const snapshot = stateRef.current
    if (!isDocumentContextAvailable(snapshot)) {
      setHoverTarget(null)
      return
    }
    const workspace = createWorkspaceProviderInput(snapshot.workspace)
    const compileRequestKey = createEditorCompileRequestKey(snapshot)
    try {
      const resolution = await resolveDocumentPointTarget({
        provider: api,
        state: snapshot,
        point: hit,
        mode: 'exact',
        shouldContinue: () =>
          hoverRequestIdRef.current === requestId &&
          createEditorCompileRequestKey(stateRef.current) === compileRequestKey
      })
      if (!resolution || resolution.blocked) return
      const triggerRange = resolution.target.range
      if (
        resolution.target.kind === 'invisibleSource' ||
        resolution.target.kind === 'providerCoarse' ||
        hoverRequestIdRef.current !== requestId
      ) return
      const retainedTarget = hoverTargetRef.current
      if (
        retainedTarget &&
        sourceRangeContains(retainedTarget.context.range, triggerRange)
      ) return
      const context = await api.inspectDocumentContext({
        workspace,
        filePath: triggerRange.filePath,
        startOffset: triggerRange.start.offset,
        endOffset: triggerRange.end.offset
      })
      if (!context || hoverRequestIdRef.current !== requestId) return
      const boxes = await api.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: context.range.filePath,
        startOffset: context.range.start.offset,
        endOffset: context.range.end.offset
      })
      const current = stateRef.current
      if (
        hoverRequestIdRef.current !== requestId ||
        current.workspace.sourceRevision !== workspace.sourceRevision ||
        current.workspace.renderGeneration !== workspace.renderGeneration ||
        createEditorCompileRequestKey(current) !== compileRequestKey ||
        !isDocumentContextAvailable(current) ||
        !canDocumentInteractWithSourceRange(current, context.range) ||
        boxes.length === 0
      ) return
      const nextTarget = {
        activation: 'hover' as const,
        context,
        triggerRange,
        sourceRevision: workspace.sourceRevision,
        renderGeneration: workspace.renderGeneration,
        boxes
      }
      hoverTargetRef.current = nextTarget
      setHoverTarget(nextTarget)
    } catch {
      // A failed probe must not make the last valid pointer target disappear.
      // Explicit modality changes call clearHover instead.
    }
  }, [api, stateRef])

  const enqueueHoverInspection = useCallback((
    hit: PreviewPagePoint,
    requestId: number
  ): void => {
    pendingHoverInspectionRef.current = { hit, requestId }
    if (hoverInspectionRunningRef.current) return

    hoverInspectionRunningRef.current = true
    void (async () => {
      try {
        while (pendingHoverInspectionRef.current) {
          const pending = pendingHoverInspectionRef.current
          pendingHoverInspectionRef.current = null
          await inspectHoverTarget(pending.hit, pending.requestId)
        }
      } finally {
        hoverInspectionRunningRef.current = false
      }
    })()
  }, [inspectHoverTarget])

  const inspectHover = useCallback((hit: PreviewPagePoint): void => {
    if (!api || mode === 'caret' || mode === 'off') return
    cancelHoverDwell()
    const requestId = ++hoverRequestIdRef.current
    if (mode === 'hover') {
      enqueueHoverInspection(hit, requestId)
      return
    }
    hoverDwellTimerRef.current = window.setTimeout(() => {
      hoverDwellTimerRef.current = null
      enqueueHoverInspection(hit, requestId)
    }, HOVER_DWELL_MS)
  }, [api, cancelHoverDwell, enqueueHoverInspection, mode])

  const caretKey = mode === 'caret' ? createCaretInspectionKey(state) : null
  useEffect(() => {
    setCaretTarget(null)
    if (!api || !caretKey) return
    const snapshot = stateRef.current
    const range = snapshot.selectedSourceRange
    if (!range) return
    const workspace = createWorkspaceProviderInput(snapshot.workspace)
    let disposed = false
    const cancel = schedule(async () => {
      await api.inspectDocumentContext({
        workspace,
        filePath: range.filePath,
        startOffset: range.start.offset,
        endOffset: range.end.offset
      }).then(async (context) => {
        if (!context || disposed || createCaretInspectionKey(stateRef.current) !== caretKey) {
          return
        }
        const boxes = await api.renderedSelectionBoxesForSourceRange({
          workspace,
          filePath: context.range.filePath,
          startOffset: context.range.start.offset,
          endOffset: context.range.end.offset
        })
        const current = stateRef.current
        if (
          disposed ||
          boxes.length === 0 ||
          createCaretInspectionKey(current) !== caretKey ||
          current.workspace.sourceRevision !== workspace.sourceRevision ||
          current.workspace.renderGeneration !== workspace.renderGeneration
        ) return
        setCaretTarget({
          activation: 'caret',
          context,
          triggerRange: range,
          sourceRevision: workspace.sourceRevision,
          renderGeneration: workspace.renderGeneration,
          boxes
        })
      }).catch(() => undefined)
    })
    return () => { disposed = true; cancel() }
  }, [api, caretKey, schedule, stateRef])

  const selectionKey = selectionInspectionSuspension
    ? null
    : createSelectionInspectionKey(state)
  useEffect(() => {
    if (selectionInspectionSuspension === 'inline-edit') {
      preserveSelectionContextRef.current = true
      return
    }
    if (selectionInspectionSuspension === 'drag') {
      preserveSelectionContextRef.current = false
      setSelectionContext(null)
      return
    }
    if (!api || !selectionKey) {
      if (!preserveSelectionContextRef.current) setSelectionContext(null)
      return
    }
    if (!preserveSelectionContextRef.current) setSelectionContext(null)
    const snapshot = stateRef.current
    const range = snapshot.selectedSourceRange
    if (!range) return
    const workspace = createWorkspaceProviderInput(snapshot.workspace)
    let disposed = false
    const cancel = schedule(async () => {
      await api.inspectDocumentContext({
        workspace,
        filePath: range.filePath,
        startOffset: range.start.offset,
        endOffset: range.end.offset,
        includeStructuralActions: true
      }).then((context) => {
        if (
          disposed ||
          createSelectionInspectionKey(stateRef.current) !== selectionKey
        ) return
        preserveSelectionContextRef.current = false
        setSelectionContext(context)
      }).catch(() => {
        if (disposed) return
        preserveSelectionContextRef.current = false
        setSelectionContext(null)
      })
    })
    return () => { disposed = true; cancel() }
  }, [api, selectionInspectionSuspension, selectionKey, schedule, stateRef])

  useEffect(clearHover, [clearHover, mode, state.workspace.renderGeneration, state.workspace.sourceRevision])
  useEffect(() => cancelHoverDwell, [cancelHoverDwell])

  return {
    hoverTarget: mode === 'off' ? null : mode === 'caret' ? caretTarget : hoverTarget,
    selectionContext,
    inspectHover,
    clearHover
  }
}

function createCaretInspectionKey(state: EditorState): string | null {
  const range = state.selectedSourceRange
  if (
    !isDocumentContextAvailable(state) ||
    !range ||
    !canDocumentInteractWithSourceRange(state, range) ||
    range.start.offset !== range.end.offset ||
    state.selectedRenderedPositions.length === 0
  ) return null
  return [
    state.workspace.rootPath,
    state.workspace.sourceRevision,
    state.workspace.renderGeneration,
    range.filePath,
    range.start.offset
  ].join(':')
}

function sourceRangeContains(container: SourceRange, candidate: SourceRange): boolean {
  return (
    container.filePath === candidate.filePath &&
    container.start.offset <= candidate.start.offset &&
    candidate.start.offset < container.end.offset &&
    candidate.end.offset <= container.end.offset
  )
}

function isDocumentContextAvailable(state: EditorState): boolean {
  return (
    (state.mode === 'document' || state.mode === 'split') &&
    state.activeEditingSurface === 'document' &&
    state.preview.kind === 'typst' &&
    !state.sourceLensPreview &&
    !state.documentNodeDragPreview
  )
}

function createSelectionInspectionKey(state: EditorState): string | null {
  const range = state.selectedSourceRange
  if (
    !isDocumentContextAvailable(state) ||
    !range ||
    !canDocumentInteractWithSourceRange(state, range) ||
    range.start.offset === range.end.offset ||
    state.selectedRenderedSelectionBoxes.length === 0
  ) return null
  return [
    state.workspace.rootPath,
    state.workspace.sourceRevision,
    state.workspace.renderGeneration,
    range.filePath,
    range.start.offset,
    range.end.offset
  ].join(':')
}
