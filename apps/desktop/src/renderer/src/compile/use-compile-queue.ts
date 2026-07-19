import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import type {
  IncrementalSvgFrame,
  TylinaApi
} from '../../../shared/document-intelligence'
import {
  applyIncrementalSvgRenderResult,
  createCompileErrorSummary,
  createEditorCompileRequestKey,
  markEditorCompileFailed,
  markEditorCompiling,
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

type IncrementalSvgCompileProvider = Pick<
  TylinaApi['documentIntelligence'],
  'compileToIncrementalSvgFrame'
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

export function useEditorCompileQueue({
  documentIntelligence,
  editorState,
  editorStateRef,
  setEditorState,
  hasLoadedWorkspaceSession,
  isBrowsingWorkspaceWithoutMain
}: {
  documentIntelligence: IncrementalSvgCompileProvider | undefined
  editorState: EditorState
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  hasLoadedWorkspaceSession: boolean
  isBrowsingWorkspaceWithoutMain: boolean
}): EditorCompileQueueController {
  const compileQueueRef = useRef<LatestOnlyAsyncQueue<EditorCompileQueueRequest> | null>(null)
  const renderAcknowledgementRef = useRef<{
    queueKey: string
    resolve: () => void
  } | null>(null)
  const [incrementalSvgRenderJob, setIncrementalSvgRenderJob] =
    useState<IncrementalSvgRenderJob | null>(null)
  const compileRequestKey = createEditorCompileRequestKey(editorState)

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
          full: request.baseSourceRevision === null
        }),
      onResolve: (request, frame) => {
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
        setEditorState((currentState) =>
          canApplyEditorCompileResult(currentState, request)
            ? markEditorCompileFailed(currentState, createCompileErrorSummary(error))
            : currentState
        )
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
  }, [documentIntelligence, editorStateRef, setEditorState])

  useEffect(() => {
    if (!documentIntelligence || !hasLoadedWorkspaceSession || isBrowsingWorkspaceWithoutMain) {
      return
    }

    const request = createEditorCompileQueueRequest(editorState)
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
  }, [acknowledgeIncrementalSvgRender, setEditorState])

  const handleIncrementalSvgRenderError = useCallback((
    request: EditorCompileQueueRequest,
    error: unknown
  ): void => {
    setIncrementalSvgRenderJob((currentJob) =>
      currentJob?.request.queueKey === request.queueKey ? null : currentJob
    )
    if (request.baseSourceRevision !== null) {
      compileQueueRef.current?.enqueue(
        createEditorCompileQueueRequest(editorStateRef.current, {
          forceFullRender: true
        })
      )
      acknowledgeIncrementalSvgRender(request)
      return
    }

    console.error('Incremental SVG render failed after full render reset', error)
    acknowledgeIncrementalSvgRender(request)
  }, [acknowledgeIncrementalSvgRender, editorStateRef])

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
