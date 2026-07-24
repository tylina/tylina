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
  applyDocumentDragSelection,
  applyDocumentBlankPointPlaceholderAnchor,
  applyDocumentPointTargetResolution,
  applyDocumentShiftClickSelection,
  canDocumentInteractWithSourceRange,
  canApplyResolvedDocumentDragSelection,
  createDocumentInteractableFilePaths,
  createRenderedHitForPagePoint,
  createSourceRangeBetweenSourceRanges,
  type EditorState
} from '../editor/state'
import { nextSourceOffset } from '../editor/source-text'
import {
  createDocumentPointerEndAction,
  isDocumentDragPastClickTolerance
} from './pointer-interaction'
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
  sourceLensDraftRef
}: {
  documentIntelligence: DocumentPageHitProvider | undefined
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  sourceLensDraftRef: MutableRefObject<unknown | null>
}): DocumentPageInteractions {
  const documentDragAnchorRef = useRef<DocumentDragAnchor | null>(null)
  const renderedPositionPreferenceRef =
    useRef<DocumentRenderedPositionPreference | null>(null)
  const documentDragRequestIdRef = useRef(0)
  const documentDragLastAppliedRequestIdRef = useRef(0)
  const [isDocumentDragSelectionActive, setIsDocumentDragSelectionActive] =
    useState(false)

  function handlePreviewPageDragStart({
    pageIndex,
    pagePoint,
    clientPoint,
    shiftKey
  }: PreviewPagePointerPoint): void {
    if (sourceLensDraftRef.current) {
      return
    }

    documentDragRequestIdRef.current += 1
    documentDragLastAppliedRequestIdRef.current = 0
    setIsDocumentDragSelectionActive(false)
    documentDragAnchorRef.current = {
      pageIndex,
      pagePoint,
      clientPoint,
      shiftKey,
      renderGeneration: editorStateRef.current.workspace.renderGeneration,
      sourceRevision: editorStateRef.current.workspace.sourceRevision
    }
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

    setIsDocumentDragSelectionActive(true)
    const requestId = ++documentDragRequestIdRef.current
    void applyResolvedDocumentDragSelection({
      sourceState,
      anchor,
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
      setIsDocumentDragSelectionActive(false)
      handlePreviewPagePoint(point)
      return Promise.resolve()
    }

    if (pointerEndAction === 'shift-click') {
      setIsDocumentDragSelectionActive(false)
      handlePreviewPageShiftClick(point)
      return Promise.resolve()
    }

    if (!anchor || pointerEndAction === 'ignore') {
      setIsDocumentDragSelectionActive(false)
      return Promise.resolve()
    }

    return applyResolvedDocumentDragSelection({
      sourceState,
      anchor,
      point,
      requestId,
      requireActiveDrag: false
    }).finally(() => setIsDocumentDragSelectionActive(false))
  }

  function handlePreviewPageDragCancel(): void {
    documentDragRequestIdRef.current += 1
    documentDragAnchorRef.current = null
    setIsDocumentDragSelectionActive(false)
  }

  function applyResolvedDocumentDragSelection({
    sourceState,
    anchor,
    point,
    requestId,
    requireActiveDrag
  }: {
    sourceState: EditorState
    anchor: DocumentDragAnchor
    point: PreviewPagePointerPoint
    requestId: number
    requireActiveDrag: boolean
  }): Promise<void> {
    return Promise.all([
      resolveSourceRangeForPagePoint(sourceState, anchor, 'nearest'),
      resolveSourceRangeForPagePoint(sourceState, point, 'nearest')
    ])
      .then(([anchorRange, focusRange]) => {
        if (!anchorRange || !focusRange) {
          return
        }

        if (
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
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
          ) {
            return currentState
          }

          const source = currentState.workspace.files[anchorRange.filePath]?.contents
          if (source === undefined) {
            return currentState
          }

          const selectedRange = createSourceRangeBetweenSourceRanges({
            source,
            anchorRange,
            focusRange
          })

          return selectedRange
            ? applyDocumentDragSelection(currentState, {
                selectedSourceRange: selectedRange,
                anchorRange,
                focusRange
              })
            : currentState
        })
      })
      .then(() => undefined)
      .catch(() => undefined)
  }

  function handlePreviewPageShiftClick(point: PreviewPagePoint): void {
    const sourceState = editorStateRef.current

    void resolveSourceRangeForPagePoint(sourceState, point)
      .then((focusRange) => {
        if (!focusRange) {
          return
        }

        recordRenderedOccurrencePreference(sourceState, focusRange, point)
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision ||
            !currentState.selectedSourceRange
          ) {
            return currentState
          }

          return applyDocumentShiftClickSelection(currentState, focusRange)
        })
      })
      .catch(() => undefined)
  }

  function handlePreviewPageDoubleClick(point: PreviewPagePoint): void {
    const sourceState = editorStateRef.current

    void resolveSourceRangeForPagePoint(sourceState, point)
      .then((focusRange) => {
        if (!focusRange) {
          return
        }

        recordRenderedOccurrencePreference(sourceState, focusRange, point)
        setEditorState((currentState) => {
          if (
            currentState.workspace.renderGeneration !== sourceState.workspace.renderGeneration ||
            currentState.workspace.sourceRevision !== sourceState.workspace.sourceRevision
          ) {
            return currentState
          }

          return applyDocumentDoubleClickSelection(currentState, focusRange)
        })
      })
      .catch(() => undefined)
  }

  function handlePreviewPagePoint(point: PreviewPagePoint): void {
    renderedPositionPreferenceRef.current = null
    if (sourceLensDraftRef.current) {
      return
    }

    const sourceState = editorStateRef.current

    void resolveDocumentPointForPagePoint(sourceState, point)
      .then((resolution) => {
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
      workspace: sourceState.workspace,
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
            workspace: sourceState.workspace,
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
    }).then((resolution) => (resolution.status === 'resolved' ? resolution.range : null))
  }

  async function resolveDocumentPointForPagePoint(
    sourceState: EditorState,
    point: PreviewPagePoint
  ): Promise<
    | { blocked: true }
    | { blocked: false; range: SourceRange; target: DocumentTarget | null }
    | null
  > {
    const range = await resolveSourceRangeForPagePoint(sourceState, point, 'nearest')
    if (!range || !documentIntelligence) {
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
      workspace: sourceState.workspace,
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

    return { blocked: false, range, target }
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
