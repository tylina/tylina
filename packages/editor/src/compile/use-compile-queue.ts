import { EngineOperationCancelled } from '@tylina/document-intelligence/protocol'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type {
  IncrementalSvgFrame,
  TylinaApi
} from '@tylina/editor-host/document-intelligence'
import {
  applyIncrementalSvgRenderResult,
  createCompileErrorSummary,
  createEditorCompileRequestKey,
  markEditorCompileCancelled,
  markEditorCompileFailed,
  markEditorCompiling,
  markEditorPreviewRenderFailed,
  readEditorCompileInputVariant,
  type EditorCompileInputVariant,
  type EditorState,
  type IncrementalSvgRenderStateResult
} from '../editor/state'
import {
  createLatestOnlyAsyncQueue,
  type LatestOnlyAsyncQueue
} from '../async/latest-only-queue'
import {
  canApplyEditorCompileResult,
  canMergeEditorIncrementalFrame,
  createEditorCompileQueueRequest,
  type EditorCompileQueueRequest
} from './flow'
import type { IncrementalSvgRenderJob } from '../document/preview-pane'
import { IncrementalSvgRenderInterruptedError } from '../document/preview-pane-types'

type IncrementalSvgCompileProvider = Pick<
  TylinaApi['documentIntelligence'],
  'compileToIncrementalSvgFrame' | 'activateWorkspace'
>

export interface EditorCompileQueueController {
  incrementalSvgRenderJob: IncrementalSvgRenderJob | null
  handleIncrementalSvgRenderResult(
    request: EditorCompileQueueRequest,
    result: IncrementalSvgRenderStateResult
  ): void
  handleIncrementalSvgRenderError(
    request: EditorCompileQueueRequest,
    error: unknown
  ): void
  handleIncrementalSvgRendererReset(): void
}

export interface EditorCompileRequestObservation {
  requestId: string
  previousRequestId: string | null
  sourceRevision: number
  baseSourceRevision: number | null
  variant: EditorCompileInputVariant
  disposition: 'enqueue' | 'skip-same'
}

export type EditorCompileRequestObserver = (
  sample: EditorCompileRequestObservation
) => void

export type EditorCompileFramePresentation =
  | 'present'
  | 'replace-with-full-render'

export function useEditorCompileQueue({
  documentIntelligence,
  editorState,
  editorStateRef,
  setEditorState,
  hasLoadedWorkspaceSession,
  isBrowsingWorkspaceWithoutMain,
  resolveFramePresentation,
  onCompileSettled
}: {
  documentIntelligence: IncrementalSvgCompileProvider | undefined
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  hasLoadedWorkspaceSession: boolean
  isBrowsingWorkspaceWithoutMain: boolean
  resolveFramePresentation?: (
    request: EditorCompileQueueRequest,
    frame: IncrementalSvgFrame
  ) => EditorCompileFramePresentation
  onCompileSettled?: (
    request: EditorCompileQueueRequest,
    outcome: 'presented' | 'failed'
  ) => void
}): EditorCompileQueueController {
  const compileQueueRef = useRef<LatestOnlyAsyncQueue<EditorCompileQueueRequest> | null>(null)
  const renderAcknowledgementRef = useRef<{
    queueKey: string
    resolve: () => void
  } | null>(null)
  const fullRenderRetryRequestKeyRef = useRef<string | null>(null)
  const lastAutomaticCompileRequestKeyRef = useRef<string | null>(null)
  const [incrementalSvgRenderJob, setIncrementalSvgRenderJob] =
    useState<IncrementalSvgRenderJob | null>(null)
  const compileRequestKey = createEditorCompileRequestKey(editorState)
  const { rootPath, mainFilePath } = editorState.workspace

  useLayoutEffect(() => {
    documentIntelligence?.activateWorkspace?.({ rootPath, mainFilePath })
  }, [documentIntelligence, rootPath, mainFilePath])

  const acknowledgeIncrementalSvgRender = useCallback((
    request: EditorCompileQueueRequest
  ): void => {
    const acknowledgement = renderAcknowledgementRef.current
    if (!acknowledgement || acknowledgement.queueKey !== request.queueKey) {
      return
    }

    renderAcknowledgementRef.current = null
    acknowledgement.resolve()
  }, [])

  useEffect(() => {
    if (!documentIntelligence) {
      compileQueueRef.current?.dispose()
      compileQueueRef.current = null
      return
    }

    const compileQueue = createLatestOnlyAsyncQueue<
      EditorCompileQueueRequest,
      IncrementalSvgFrame
    >({
      getKey: (request) => request.queueKey,
      run: (request) =>
        documentIntelligence.compileToIncrementalSvgFrame({
          workspace: request.workspace,
          full: request.baseSourceRevision === null,
          ...(request.documentAnchorFrameProbe
            ? {
                documentTargetProbe: {
                  filePath:
                    request.documentAnchorFrameProbe.selectedSourceRange.filePath,
                  offset:
                    request.documentAnchorFrameProbe.selectedSourceRange.start.offset
                }
              }
            : {})
        }),
      onResolve: (request, frame) => {
        if (!canMergeEditorIncrementalFrame(editorStateRef.current, request)) {
          return
        }

        const presentation =
          resolveFramePresentation?.(request, frame) ?? 'present'
        if (presentation === 'replace-with-full-render') {
          compileQueue.enqueueAfterActive(
            createEditorCompileQueueRequest(editorStateRef.current, {
              forceFullRender: true
            })
          )
          return
        }
        if (!canMergeEditorIncrementalFrame(editorStateRef.current, request)) {
          return
        }

        return new Promise<void>((resolve) => {
          renderAcknowledgementRef.current = {
            queueKey: request.queueKey,
            resolve
          }
          setIncrementalSvgRenderJob({ request, frame })
        })
      },
      onReject: (request, error) => {
        if (error instanceof EngineOperationCancelled) {
          compileQueue.cancelPending()
          setEditorState((currentState) => {
            if (!canMergeEditorIncrementalFrame(currentState, request)) return currentState
            const cancelled = markEditorCompileCancelled(currentState)
            lastAutomaticCompileRequestKeyRef.current = createEditorCompileRequestKey(cancelled)
            return cancelled
          })
          onCompileSettled?.(request, 'failed')
          return
        }
        if (fullRenderRetryRequestKeyRef.current === request.requestKey) {
          fullRenderRetryRequestKeyRef.current = null
        }
        setEditorState((currentState) =>
          canApplyEditorCompileResult(currentState, request)
            ? markEditorCompileFailed(currentState, createCompileErrorSummary(error))
            : currentState
        )
        onCompileSettled?.(request, 'failed')
      }
    })

    compileQueueRef.current = compileQueue
    return () => {
      compileQueue.dispose()
      renderAcknowledgementRef.current?.resolve()
      renderAcknowledgementRef.current = null
      if (compileQueueRef.current === compileQueue) {
        compileQueueRef.current = null
      }
    }
  }, [
    documentIntelligence,
    rootPath,
    mainFilePath,
    editorStateRef,
    resolveFramePresentation,
    setEditorState,
    onCompileSettled
  ])

  useEffect(() => {
    if (!documentIntelligence || !hasLoadedWorkspaceSession || isBrowsingWorkspaceWithoutMain) {
      lastAutomaticCompileRequestKeyRef.current = null
      return
    }

    const request = createEditorCompileQueueRequest(editorState)
    const isSameRequest =
      lastAutomaticCompileRequestKeyRef.current === request.requestKey
    observeEditorCompileRequest({
      request,
      previousRequestKey: lastAutomaticCompileRequestKeyRef.current,
      state: editorState,
      disposition: isSameRequest ? 'skip-same' : 'enqueue'
    })
    if (isSameRequest) {
      return
    }
    lastAutomaticCompileRequestKeyRef.current = request.requestKey
    setEditorState((currentState) =>
      canApplyEditorCompileResult(currentState, request)
        ? markEditorCompiling(currentState)
        : currentState
    )

    compileQueueRef.current?.enqueue(request)
  }, [
    documentIntelligence,
    hasLoadedWorkspaceSession,
    isBrowsingWorkspaceWithoutMain,
    compileRequestKey,
    setEditorState
  ])

  const handleIncrementalSvgRenderResult = useCallback((
    request: EditorCompileQueueRequest,
    result: IncrementalSvgRenderStateResult
  ): void => {
    if (fullRenderRetryRequestKeyRef.current === request.requestKey) {
      fullRenderRetryRequestKeyRef.current = null
    }
    setIncrementalSvgRenderJob((currentJob) =>
      currentJob?.request.queueKey === request.queueKey ? null : currentJob
    )
    setEditorState((currentState) =>
      canMergeEditorIncrementalFrame(currentState, request)
        ? applyIncrementalSvgRenderResult(currentState, result, {
            artifactWorkspace: request.workspace,
            currentInput: canApplyEditorCompileResult(currentState, request)
          })
        : currentState
    )
    acknowledgeIncrementalSvgRender(request)
    onCompileSettled?.(request, 'presented')
  }, [acknowledgeIncrementalSvgRender, onCompileSettled, setEditorState])

  const handleIncrementalSvgRenderError = useCallback((
    request: EditorCompileQueueRequest,
    error: unknown
  ): void => {
    setIncrementalSvgRenderJob((currentJob) =>
      currentJob?.request.queueKey === request.queueKey ? null : currentJob
    )
    const requiresFullRender =
      request.baseSourceRevision !== null ||
      error instanceof IncrementalSvgRenderInterruptedError
    if (requiresFullRender) {
      if (canMergeEditorIncrementalFrame(editorStateRef.current, request)) {
        compileQueueRef.current?.enqueueAfterActive(createEditorCompileQueueRequest(
          editorStateRef.current,
          { forceFullRender: true }
        ))
      }
      acknowledgeIncrementalSvgRender(request)
      return
    }

    const currentState = editorStateRef.current
    if (canMergeEditorIncrementalFrame(currentState, request)) {
      const retryRequest = createEditorCompileQueueRequest(currentState, {
        forceFullRender: true
      })
      if (fullRenderRetryRequestKeyRef.current !== retryRequest.requestKey) {
        fullRenderRetryRequestKeyRef.current = retryRequest.requestKey
        compileQueueRef.current?.enqueueAfterActive(retryRequest)
        acknowledgeIncrementalSvgRender(request)
        return
      }
    }

    setEditorState((currentState) =>
      canApplyEditorCompileResult(currentState, request)
        ? markEditorPreviewRenderFailed(
            currentState,
            createPreviewRenderErrorSummary(error)
          )
        : currentState
    )
    acknowledgeIncrementalSvgRender(request)
    onCompileSettled?.(request, 'failed')
  }, [acknowledgeIncrementalSvgRender, editorStateRef, onCompileSettled])

  const handleIncrementalSvgRendererReset = useCallback((): void => {
    if (!documentIntelligence || editorStateRef.current.preview.kind !== 'typst') {
      return
    }

    compileQueueRef.current?.enqueue(
      createEditorCompileQueueRequest(editorStateRef.current, {
        forceFullRender: true
      })
    )
  }, [documentIntelligence, editorStateRef])

  return {
    incrementalSvgRenderJob,
    handleIncrementalSvgRenderResult,
    handleIncrementalSvgRenderError,
    handleIncrementalSvgRendererReset
  }
}

function observeEditorCompileRequest({
  request,
  previousRequestKey,
  state,
  disposition
}: {
  request: EditorCompileQueueRequest
  previousRequestKey: string | null
  state: EditorState
  disposition: EditorCompileRequestObservation['disposition']
}): void {
  const observer = window.__tylinaEditorCompileRequestObserver
  if (!observer) return
  try {
    observer({
      requestId: createCompileRequestDiagnosticId(request.requestKey),
      previousRequestId: previousRequestKey
        ? createCompileRequestDiagnosticId(previousRequestKey)
        : null,
      sourceRevision: request.sourceRevision,
      baseSourceRevision: request.baseSourceRevision,
      variant: readEditorCompileInputVariant(state),
      disposition
    })
  } catch {
    // Profiling must never change editor behavior.
  }
}

function createCompileRequestDiagnosticId(requestKey: string): string {
  let hash = 2166136261
  for (let index = 0; index < requestKey.length; index += 1) {
    hash ^= requestKey.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function createPreviewRenderErrorSummary(error: unknown): string {
  const detail = error instanceof Error ? error.message.trim() : String(error).trim()
  return detail
    ? `Preview rendering failed: ${detail}`
    : 'Preview rendering failed'
}
