import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { SourceRange } from '@tylina/document-intelligence'

import type {
  RenderedSelectionBox,
  TylinaApi
} from '@tylina/editor-host/document-intelligence'
import {
  canDocumentInteractWithSourceRange,
  createEditorCompileWorkspace,
  type EditorState
} from '../editor/state'

type DocumentNodeHoverApi = Pick<
  TylinaApi['documentIntelligence'],
  | 'documentTargetForSourceOffset'
  | 'renderedSelectionBoxesForSourceRange'
>

interface PendingNodePreview {
  requestId: number
  key: string
  range: SourceRange
  state: EditorState
}

interface DocumentNodeDragFeedback {
  key: string
  boxes: RenderedSelectionBox[]
}

const DOCUMENT_NODE_PREVIEW_CACHE_LIMIT = 96

export function useDocumentNodeHoverPreview({
  api,
  editorState,
  editorStateRef,
  hasActiveSourceLens
}: {
  api: DocumentNodeHoverApi | undefined
  editorState: EditorState
  editorStateRef: RefObject<EditorState>
  hasActiveSourceLens: () => boolean
}): {
  previewBoxes: RenderedSelectionBox[]
  previewNode: (range: SourceRange | null) => void
} {
  const [previewBoxes, setPreviewBoxes] = useState<RenderedSelectionBox[]>([])
  const [dragFeedback, setDragFeedback] = useState<DocumentNodeDragFeedback | null>(null)
  const requestIdRef = useRef(0)
  const pendingRef = useRef<PendingNodePreview | null>(null)
  const activeRef = useRef<PendingNodePreview | null>(null)
  const cacheRef = useRef(new Map<string, RenderedSelectionBox[]>())
  const sourceLensActive = hasActiveSourceLens()
  const dragFeedbackKey = createDocumentNodeDragFeedbackKey(editorState)

  const drainQueue = useCallback(async (): Promise<void> => {
    if (activeRef.current || !api) return
    let pending = pendingRef.current
    while (pending) {
      const candidate = pending
      pendingRef.current = null
      activeRef.current = candidate
      try {
        const target = await api.documentTargetForSourceOffset({
          workspace: candidate.state.workspace,
          filePath: candidate.range.filePath,
          offset: candidate.range.start.offset,
          context: {
            selectedStartOffset: candidate.range.start.offset,
            selectedEndOffset: candidate.range.end.offset,
            originStartOffset: candidate.range.start.offset,
            originEndOffset: candidate.range.end.offset,
            direction: 'right',
            intent: 'select'
          }
        })
        if (requestIdRef.current === candidate.requestId) {
          const previewRange = !target || target.kind === 'invisibleSource'
            ? null
            : target.kind === 'text'
              ? candidate.range
              : target.range
          const boxes = previewRange
            ? await api.renderedSelectionBoxesForSourceRange({
                workspace: candidate.state.workspace,
                filePath: previewRange.filePath,
                startOffset: previewRange.start.offset,
                endOffset: previewRange.end.offset
              })
            : []
          const current = editorStateRef.current
          if (
            current.workspace.rootPath === candidate.state.workspace.rootPath &&
            current.workspace.sourceRevision === candidate.state.workspace.sourceRevision &&
            current.workspace.renderGeneration === candidate.state.workspace.renderGeneration &&
            canPreviewDocumentNode(current, candidate.range, hasActiveSourceLens())
          ) {
            storePreviewBoxes(cacheRef.current, candidate.key, boxes)
            if (requestIdRef.current === candidate.requestId) setPreviewBoxes(boxes)
          }
        }
      } catch {
        if (requestIdRef.current === candidate.requestId) setPreviewBoxes([])
      } finally {
        activeRef.current = null
      }
      pending = pendingRef.current
    }
  }, [api, editorStateRef, hasActiveSourceLens])

  const previewNode = useCallback((range: SourceRange | null): void => {
    const state = editorStateRef.current
    if (!range || !api || !canPreviewDocumentNode(state, range, hasActiveSourceLens())) {
      requestIdRef.current += 1
      pendingRef.current = null
      setPreviewBoxes([])
      return
    }
    const key = createDocumentNodePreviewKey(state, range)
    const cached = cacheRef.current.get(key)
    if (cached) {
      requestIdRef.current += 1
      pendingRef.current = null
      setPreviewBoxes(cached)
      return
    }
    const active = activeRef.current
    if (active?.key === key) {
      pendingRef.current = null
      requestIdRef.current = active.requestId
      return
    }
    if (pendingRef.current?.key === key) return

    const pending: PendingNodePreview = {
      requestId: ++requestIdRef.current,
      key,
      range,
      state
    }
    pendingRef.current = pending
    setPreviewBoxes([])
    void drainQueue()
  }, [api, drainQueue, editorStateRef, hasActiveSourceLens])

  useEffect(() => {
    requestIdRef.current += 1
    pendingRef.current = null
    cacheRef.current.clear()
    if (!editorState.documentNodeDragPreview) setPreviewBoxes([])
  }, [
    editorState.workspace.rootPath,
    editorState.workspace.sourceRevision,
    editorState.workspace.renderGeneration,
    editorState.preview.kind,
    editorState.sourceLensPreview,
    editorState.preamblePreview,
    editorState.documentNodeDragPreview,
    editorState.documentComposition,
    editorState.documentAnchor,
    sourceLensActive
  ])

  useEffect(() => {
    const patch = editorState.documentNodeDragPreview
    if (!api || !patch || !dragFeedbackKey) {
      if (!patch) setDragFeedback(null)
      return
    }
    let disposed = false
    const workspace = createEditorCompileWorkspace(editorState)
    void api.documentTargetForSourceOffset({
      workspace,
      filePath: patch.selectedSourceRange.filePath,
      offset: patch.selectedSourceRange.start.offset,
      context: {
        selectedStartOffset: patch.selectedSourceRange.start.offset,
        selectedEndOffset: patch.selectedSourceRange.end.offset,
        originStartOffset: patch.selectedSourceRange.start.offset,
        originEndOffset: patch.selectedSourceRange.end.offset,
        direction: 'right',
        intent: 'select'
      }
    }).then((target) => {
      const previewRange = !target || target.kind === 'invisibleSource'
        ? null
        : target.kind === 'text'
          ? patch.selectedSourceRange
          : target.range
      return previewRange
        ? api.renderedSelectionBoxesForSourceRange({
            workspace,
            filePath: previewRange.filePath,
            startOffset: previewRange.start.offset,
            endOffset: previewRange.end.offset
          })
        : []
    }).then((boxes) => {
      if (
        !disposed &&
        createDocumentNodeDragFeedbackKey(editorStateRef.current) === dragFeedbackKey
      ) {
        setDragFeedback({ key: dragFeedbackKey, boxes })
      }
    }).catch(() => {
      if (
        !disposed &&
        createDocumentNodeDragFeedbackKey(editorStateRef.current) === dragFeedbackKey
      ) {
        setDragFeedback({ key: dragFeedbackKey, boxes: [] })
      }
    })
    return () => {
      disposed = true
    }
  }, [api, dragFeedbackKey, editorState, editorStateRef])

  return {
    previewBoxes: dragFeedback?.key === dragFeedbackKey ? dragFeedback.boxes : previewBoxes,
    previewNode
  }
}

function createDocumentNodeDragFeedbackKey(state: EditorState): string | null {
  const patch = state.documentNodeDragPreview
  if (!patch || state.compileStatus !== 'success' || state.preview.kind !== 'typst') return null
  const workspace = createEditorCompileWorkspace(state)
  if (
    state.preview.snapshot.sourceRevision !== workspace.sourceRevision ||
    state.preview.snapshot.renderGeneration !== workspace.renderGeneration
  ) return null
  return JSON.stringify([
    patch.sessionId,
    patch.draftRevision,
    patch.filePath,
    patch.selectedSourceRange.start.offset,
    patch.selectedSourceRange.end.offset,
    state.preview.snapshot.sourceRevision,
    state.preview.snapshot.renderGeneration
  ])
}

export function canPreviewDocumentNode(
  state: EditorState,
  range: SourceRange,
  sourceLensActive: boolean
): boolean {
  return (
    state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === state.workspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === state.workspace.renderGeneration &&
    !state.sourceLensPreview &&
    !state.preamblePreview &&
    !state.documentNodeDragPreview &&
    !state.documentComposition &&
    !state.documentAnchor &&
    !sourceLensActive &&
    canDocumentInteractWithSourceRange(state, range)
  )
}

function createDocumentNodePreviewKey(state: EditorState, range: SourceRange): string {
  return JSON.stringify([
    state.workspace.rootPath,
    state.workspace.sourceRevision,
    state.workspace.renderGeneration,
    range.filePath,
    range.start.offset,
    range.end.offset
  ])
}

function storePreviewBoxes(
  cache: Map<string, RenderedSelectionBox[]>,
  key: string,
  boxes: RenderedSelectionBox[]
): void {
  cache.delete(key)
  cache.set(key, boxes.map((box) => ({ ...box })))
  while (cache.size > DOCUMENT_NODE_PREVIEW_CACHE_LIMIT) {
    const oldestKey = cache.keys().next().value
    if (oldestKey === undefined) return
    cache.delete(oldestKey)
  }
}
