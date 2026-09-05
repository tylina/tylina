import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react'
import type { SourceRange } from '@tylina/document-intelligence'

import type {
  RenderedPosition,
  RenderedSelectionBox,
  TylinaApi
} from '@tylina/editor-host/document-intelligence'
import {
  applyDocumentCaretMappingResult,
  applySelectedRenderedSelectionBoxes,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedSelection,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  projectDocumentInlineMarkupSourceRange,
  readActiveDocumentInlineMarkupSourceProjection,
  createSourceRangeForSelection,
  createWorkspaceProviderInput,
  type EditorState,
  type SourceSelection
} from '../editor/state'
import { isSameSourceRange } from '../editor/source-range'
import { measureDocumentFeedbackQuery } from './document-feedback-performance'
import {
  resolveDocumentCollapsedSourceFeedback,
  type DocumentCollapsedSourceFeedbackTargetHint
} from './feedback-resolution'
import { collapseRenderedCaretOccurrenceAliases } from './rendered-caret-occurrences'

interface DocumentRenderedFeedbackMappingOptions {
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  editorState: EditorState
  editorStateRef: RefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  renderedPositionPreferenceRef: MutableRefObject<DocumentRenderedPositionPreference | null>
  resolvedDocumentTargetRef?: RefObject<
    DocumentCollapsedSourceFeedbackTargetHint | null
  >
  onDocumentFeedbackTarget: (
    state: EditorState,
    target: Awaited<ReturnType<TylinaApi['documentIntelligence']['documentTargetForSourceOffset']>>
  ) => boolean | void
}

export interface DocumentRenderedFeedbackPresentation {
  positions: RenderedPosition[]
  caretMappingPending: boolean
  caretPresentationKey: string | null
  selectionBoxes: RenderedSelectionBox[]
  selectionMappingPending: boolean
}

export function useDocumentRenderedFeedbackMapping({
  documentIntelligence,
  editorState,
  editorStateRef,
  setEditorState,
  renderedPositionPreferenceRef,
  resolvedDocumentTargetRef,
  onDocumentFeedbackTarget
}: DocumentRenderedFeedbackMappingOptions): DocumentRenderedFeedbackPresentation {
  const onDocumentFeedbackTargetRef = useRef(onDocumentFeedbackTarget)
  const [resolvedCaretMappingIdentity, setResolvedCaretMappingIdentity] =
    useState<string | null>(
      editorState.selectedRenderedPositions.length > 0
        ? createPresentedDocumentCaretMappingIdentity(editorState)
        : null
    )
  const resolvedPositionPreferenceRef =
    useRef<DocumentRenderedPositionPreference | null>(null)
  const [resolvedSelectionMappingIdentity, setResolvedSelectionMappingIdentity] =
    useState<string | null>(
      editorState.selectedRenderedSelectionBoxes.length > 0
        ? createDocumentSelectionMappingIdentity(editorState)
        : null
    )
  const retainedSelectionBoxesRef = useRef<RenderedSelectionBox[]>(
    editorState.selectedRenderedSelectionBoxes
  )
  const retainedCaretPositionsRef = useRef<RenderedPosition[]>(
    editorState.selectedRenderedPositions
  )
  const presentedCaretMappingIdentity =
    createPresentedDocumentCaretMappingIdentity(editorState)
  const selectionMappingIdentity = canResolveSelectedRenderedSelection(editorState)
    ? createDocumentSelectionMappingIdentity(editorState)
    : null
  const feedbackMappingIdentity = presentedCaretMappingIdentity
    ? `caret:${presentedCaretMappingIdentity}`
    : selectionMappingIdentity
      ? `selection:${selectionMappingIdentity}`
      : null
  const previousFeedbackMappingIdentityRef = useRef(feedbackMappingIdentity)
  const invalidatedCaretMappingIdentityRef = useRef<string | null>(null)
  const invalidatedSelectionMappingIdentityRef = useRef<string | null>(null)
  if (previousFeedbackMappingIdentityRef.current !== feedbackMappingIdentity) {
    if (
      presentedCaretMappingIdentity &&
      editorState.selectedRenderedPositions.length === 0
    ) {
      invalidatedCaretMappingIdentityRef.current = presentedCaretMappingIdentity
    }
    if (
      selectionMappingIdentity &&
      editorState.selectedRenderedSelectionBoxes.length === 0
    ) {
      invalidatedSelectionMappingIdentityRef.current = selectionMappingIdentity
    }
    previousFeedbackMappingIdentityRef.current = feedbackMappingIdentity
  }
  if (editorState.selectedRenderedPositions.length > 0) {
    invalidatedCaretMappingIdentityRef.current = null
  }
  if (editorState.selectedRenderedSelectionBoxes.length > 0) {
    invalidatedSelectionMappingIdentityRef.current = null
  }
  const caretMappingPending = Boolean(
    presentedCaretMappingIdentity &&
    editorState.selectedRenderedPositions.length === 0 &&
    (
      presentedCaretMappingIdentity !== resolvedCaretMappingIdentity ||
      invalidatedCaretMappingIdentityRef.current === presentedCaretMappingIdentity
    )
  )
  const selectionMappingPending = Boolean(
    selectionMappingIdentity &&
    (
      selectionMappingIdentity !== resolvedSelectionMappingIdentity ||
      invalidatedSelectionMappingIdentityRef.current === selectionMappingIdentity
    )
  )
  const feedbackMappingPending = caretMappingPending || selectionMappingPending
  if (editorState.selectedRenderedPositions.length > 0) {
    retainedCaretPositionsRef.current = editorState.selectedRenderedPositions
  } else if (!feedbackMappingPending) {
    retainedCaretPositionsRef.current = []
  }
  if (editorState.selectedRenderedSelectionBoxes.length > 0) {
    retainedSelectionBoxesRef.current = editorState.selectedRenderedSelectionBoxes
  } else if (!feedbackMappingPending) {
    retainedSelectionBoxesRef.current = []
  }
  const pendingCaretPositions = caretMappingPending
    ? retainedCaretPositionsRef.current
    : selectionMappingPending && retainedSelectionBoxesRef.current.length === 0
      ? retainedCaretPositionsRef.current
      : []
  const presentedCaretPositions = editorState.selectedRenderedPositions.length > 0
    ? editorState.selectedRenderedPositions
    : pendingCaretPositions
  const pendingSelectionBoxes = selectionMappingPending
    ? retainedSelectionBoxesRef.current
    : caretMappingPending && retainedCaretPositionsRef.current.length === 0
      ? retainedSelectionBoxesRef.current
      : []
  const presentedSelectionBoxes = editorState.selectedRenderedSelectionBoxes.length > 0
    ? editorState.selectedRenderedSelectionBoxes
    : pendingSelectionBoxes
  onDocumentFeedbackTargetRef.current = onDocumentFeedbackTarget

  useEffect(() => {
    const currentSelectedRange = editorState.selectedSourceRange
    const retainedPreference = renderedPositionPreferenceRef.current
    const isCrossingDocumentTarget = Boolean(
      editorState.documentStructureSelectionReturnTarget ||
      editorState.documentInvisibleSourceTarget ||
      editorState.documentProviderCoarseTarget
    )
    if (
      retainedPreference &&
      (
        editorState.activeEditingSurface !== 'document' ||
        !currentSelectedRange ||
        retainedPreference.workspaceRootPath !== editorState.workspace.rootPath ||
        (
          !doesRenderedPreferenceBelongToRange(retainedPreference, currentSelectedRange) &&
          !isCrossingDocumentTarget
        )
      )
    ) {
      renderedPositionPreferenceRef.current = null
      resolvedPositionPreferenceRef.current = null
    }
    if (!documentIntelligence) return

    const shouldResolveCaret = canResolveSelectedRenderedCaret(editorState)
    const shouldResolveSelection = canResolveSelectedRenderedSelection(editorState)
    if (!shouldResolveCaret && !shouldResolveSelection) return
    const selectedRange = editorState.selectedSourceRange
    const caretMappingIdentity = createDocumentCaretMappingIdentity(editorState)
    const renderedPositionPreference = renderedPositionPreferenceRef.current
    const hasUnresolvedPositionPreference = Boolean(
      renderedPositionPreference &&
      renderedPositionPreference !== resolvedPositionPreferenceRef.current
    )
    if (
      shouldResolveCaret &&
      editorState.selectedRenderedPositions.length > 0 &&
      !hasUnresolvedPositionPreference
    ) {
      if (resolvedCaretMappingIdentity !== caretMappingIdentity) {
        setResolvedCaretMappingIdentity(caretMappingIdentity)
      }
      return
    }

    const workspace = createEditorCompileWorkspace(editorState)
    const canonicalWorkspace = createWorkspaceProviderInput(editorState.workspace)
    const mappingRequestKey = createEditorCompileRequestKey(editorState)
    const selectionFocusOffset =
      editorState.documentSelectionFocusOffset ?? selectedRange.end.offset
    const inlineMarkupProjection =
      readActiveDocumentInlineMarkupSourceProjection(editorState)
    const projectedSelectedRange = inlineMarkupProjection
      ? projectDocumentInlineMarkupSourceRange({
          projection: inlineMarkupProjection,
          range: selectedRange
        })
      : selectedRange
    const projectedFocusRange = inlineMarkupProjection
      ? projectDocumentInlineMarkupSourceRange({
          projection: inlineMarkupProjection,
          range: {
            filePath: selectedRange.filePath,
            start: {
              ...selectedRange.start,
              offset: selectionFocusOffset
            },
            end: {
              ...selectedRange.end,
              offset: selectionFocusOffset
            }
          }
        })
      : null
    if (!projectedSelectedRange) return
    let cancelled = false

    const renderedMappingPromise = shouldResolveSelection
      ? measureDocumentFeedbackQuery(
          window.__tylinaDocumentFeedbackPerformanceObserver,
          'selection-query',
          () => documentIntelligence.renderedSelectionBoxesForSourceRange({
            workspace,
            filePath: projectedSelectedRange.filePath,
            startOffset: projectedSelectedRange.start.offset,
            endOffset: projectedSelectedRange.end.offset
          })
        ).then(async (boxes) => {
          if (boxes.length > 0) return { kind: 'selection' as const, boxes }
          const positions = await measureDocumentFeedbackQuery(
            window.__tylinaDocumentFeedbackPerformanceObserver,
            'positions-query',
            () => documentIntelligence.renderedPositionsForSourceOffset({
              workspace,
              filePath: projectedSelectedRange.filePath,
              offset: projectedFocusRange?.start.offset ?? selectionFocusOffset
            })
          )
          return {
            kind: 'selection' as const,
            boxes: positions
              .filter((position) => position.kind === 'text')
              .map((position) => ({
                pageIndex: position.pageIndex,
                x: position.x,
                y: position.y,
                width: 2,
                height: position.height
              }))
          }
        })
      : resolveDocumentCollapsedSourceFeedback({
          documentIntelligence,
          workspace: inlineMarkupProjection
            ? canonicalWorkspace
            : workspace,
          renderedWorkspace: workspace,
          filePath: selectedRange.filePath,
          offset: selectedRange.start.offset,
          renderedOffset: projectedSelectedRange.start.offset,
          targetHint: resolvedDocumentTargetRef?.current,
          performanceObserver: window.__tylinaDocumentFeedbackPerformanceObserver
        })

    void renderedMappingPromise
      .then((result) => {
        if (cancelled) return

        const renderedPositionPreference = renderedPositionPreferenceRef.current
        const preferredResult = result.kind === 'positions'
          ? {
              ...result,
              positions: prioritizeRenderedPositionsForPoint({
                positions: result.positions,
                preference: renderedPositionPreference,
                selectedRange,
                workspaceRootPath: workspace.rootPath,
                renderGeneration: workspace.renderGeneration,
                sourceRevision: workspace.sourceRevision
              })
            }
          : result.kind === 'selection'
            ? {
                ...result,
                boxes: prioritizeRenderedSelectionBoxesForPoint({
                  boxes: result.boxes,
                  preference: renderedPositionPreference,
                  selectedRange,
                  workspaceRootPath: workspace.rootPath,
                  allowRangeTransfer: isCrossingDocumentTarget
                })
              }
            : result
        const currentStateBeforeMapping = editorStateRef.current
        const hasCurrentSelectionMappingIdentity =
          preferredResult.kind !== 'selection' ||
          createDocumentSelectionMappingIdentity(currentStateBeforeMapping) ===
            selectionMappingIdentity
        const canApplyMappingToCurrentState =
          currentStateBeforeMapping.activeEditingSurface === 'document' &&
          createEditorCompileRequestKey(currentStateBeforeMapping) === mappingRequestKey &&
          createEditorCompileWorkspace(currentStateBeforeMapping).renderGeneration ===
            workspace.renderGeneration &&
          createEditorCompileWorkspace(currentStateBeforeMapping).sourceRevision ===
            workspace.sourceRevision &&
          currentStateBeforeMapping.compileStatus === 'success' &&
          currentStateBeforeMapping.preview.kind === 'typst' &&
          isSameSourceRange(currentStateBeforeMapping.selectedSourceRange, selectedRange) &&
          hasCurrentSelectionMappingIdentity

        if (
          canApplyMappingToCurrentState &&
          preferredResult.kind !== 'selection'
        ) {
          setResolvedCaretMappingIdentity(caretMappingIdentity)
        }

        if (canApplyMappingToCurrentState && preferredResult.kind === 'positions') {
          if (renderedPositionPreferenceRef.current === renderedPositionPreference) {
            const nextPreference = updateDocumentRenderedPositionPreference({
              preference: renderedPositionPreference,
              primaryPosition: preferredResult.positions[0] ?? null,
              selectedRange,
              workspaceRootPath: workspace.rootPath,
              renderGeneration: workspace.renderGeneration,
              sourceRevision: workspace.sourceRevision
            })
            renderedPositionPreferenceRef.current = nextPreference
            resolvedPositionPreferenceRef.current = nextPreference
          }
        } else if (canApplyMappingToCurrentState && preferredResult.kind === 'selection') {
          setResolvedSelectionMappingIdentity(selectionMappingIdentity)
          if (renderedPositionPreferenceRef.current === renderedPositionPreference) {
            const nextPreference = updateDocumentRenderedSelectionPreference({
              preference: renderedPositionPreference,
              primaryBox: preferredResult.boxes[0] ?? null,
              selectedRange,
              workspaceRootPath: workspace.rootPath,
              renderGeneration: workspace.renderGeneration,
              sourceRevision: workspace.sourceRevision,
              allowRangeTransfer: isCrossingDocumentTarget
            })
            renderedPositionPreferenceRef.current = nextPreference
            resolvedPositionPreferenceRef.current = nextPreference
          }
        }

        const documentFeedbackTargetHandled = Boolean(
          canApplyMappingToCurrentState &&
          preferredResult.kind !== 'selection' &&
          onDocumentFeedbackTargetRef.current(
            currentStateBeforeMapping,
            preferredResult.target
          )
        )

        setEditorState((currentState) => {
          const hasCurrentSelectionMappingIdentity =
            preferredResult.kind !== 'selection' ||
            createDocumentSelectionMappingIdentity(currentState) ===
              selectionMappingIdentity
          if (
            currentState.activeEditingSurface !== 'document' ||
            createEditorCompileRequestKey(currentState) !== mappingRequestKey ||
            createEditorCompileWorkspace(currentState).renderGeneration !==
              workspace.renderGeneration ||
            createEditorCompileWorkspace(currentState).sourceRevision !==
              workspace.sourceRevision ||
            currentState.compileStatus !== 'success' ||
            currentState.preview.kind !== 'typst' ||
            !isSameSourceRange(currentState.selectedSourceRange, selectedRange) ||
            !hasCurrentSelectionMappingIdentity
          ) {
            return currentState
          }
          if (documentFeedbackTargetHandled) return currentState

          return preferredResult.kind === 'selection'
            ? applySelectedRenderedSelectionBoxes(currentState, preferredResult.boxes)
            : applyDocumentCaretMappingResult(currentState, preferredResult)
        })
      })
      .catch(() => {
        if (cancelled) return
        if (caretMappingIdentity) {
          setResolvedCaretMappingIdentity(caretMappingIdentity)
        }
        if (selectionMappingIdentity) {
          setResolvedSelectionMappingIdentity(selectionMappingIdentity)
        }
      })

    return () => {
      cancelled = true
    }
  }, [
    documentIntelligence,
    editorState.activeEditingSurface,
    editorState.compileStatus,
    editorState.preview.kind,
    Boolean(
      editorState.sourceLensPreview ||
      editorState.sourceComposition ||
      editorState.documentNodeDragPreview ||
      editorState.documentComposition ||
      editorState.documentAnchor
    ),
    createEditorCompileRequestKey(editorState),
    editorState.workspace.renderGeneration,
    editorState.workspace.sourceRevision,
    editorState.selectedSourceRange?.filePath,
    editorState.selectedSourceRange?.start.offset,
    editorState.selectedSourceRange?.end.offset,
    selectionMappingIdentity,
    editorState.selectedRenderedPositions.length,
    editorStateRef,
    resolvedDocumentTargetRef,
    setEditorState
  ])

  return {
    positions: presentedCaretPositions,
    caretMappingPending,
    caretPresentationKey: presentedCaretMappingIdentity,
    selectionBoxes: presentedSelectionBoxes,
    selectionMappingPending
  }
}

function createPresentedDocumentCaretMappingIdentity(
  state: EditorState
): string | null {
  if (
    (state.mode !== 'document' && state.mode !== 'split') ||
    state.activeEditingSurface !== 'document' ||
    state.sourceLensPreview ||
    state.documentNodeDragPreview ||
    state.documentInvisibleSourceTarget ||
    state.documentProviderCoarseTarget ||
    state.documentStructureSelectionReturnTarget
  ) {
    return null
  }

  return createDocumentCaretMappingIdentity(state)
}

function createDocumentCaretMappingIdentity(state: EditorState): string | null {
  const range = state.selectedSourceRange
  if (!range || range.start.offset !== range.end.offset) return null
  return [
    createEditorCompileRequestKey(state),
    range.filePath,
    range.start.offset
  ].join(':')
}

function createDocumentSelectionMappingIdentity(state: EditorState): string | null {
  const range = state.selectedSourceRange
  if (!range || range.start.offset === range.end.offset) return null
  const anchorOffset =
    state.documentSelectionAnchorOffset ?? range.start.offset
  const focusOffset =
    state.documentSelectionFocusOffset ?? range.end.offset
  const crossesDocumentTarget = Boolean(
    state.documentStructureSelectionReturnTarget ||
    state.documentInvisibleSourceTarget ||
    state.documentProviderCoarseTarget
  )
  return [
    createEditorCompileRequestKey(state),
    range.filePath,
    range.start.offset,
    range.end.offset,
    anchorOffset,
    focusOffset,
    crossesDocumentTarget ? 'crossing-target' : 'direct'
  ].join(':')
}

export interface DocumentRenderedPositionPreference {
  workspaceRootPath: string
  filePath: string
  offset: number
  pageIndex: number
  pagePoint: { x: number; y: number }
  renderGeneration: number
  sourceRevision: number
  verticalNavigation?: {
    origin: Omit<RenderedPosition, 'kind'>
    preferredX: number
  }
}

export function prioritizeRenderedPositionsForPoint({
  positions,
  preference,
  selectedRange,
  workspaceRootPath,
  renderGeneration,
  sourceRevision
}: {
  positions: RenderedPosition[]
  preference: DocumentRenderedPositionPreference | null
  selectedRange: SourceRange
  workspaceRootPath: string
  renderGeneration: number
  sourceRevision: number
}): RenderedPosition[] {
  const hasPhysicalPreference = Boolean(
    preference &&
    preference.workspaceRootPath === workspaceRootPath &&
    preference.filePath === selectedRange.filePath &&
    selectedRange.start.offset === selectedRange.end.offset
  )
  const prioritized = hasPhysicalPreference && preference
    ? positions
        .map((position, index) => ({ position, index }))
        .sort((left, right) => {
          const leftPageRank = Math.abs(left.position.pageIndex - preference.pageIndex)
          const rightPageRank = Math.abs(right.position.pageIndex - preference.pageIndex)
          if (leftPageRank !== rightPageRank) return leftPageRank - rightPageRank

          const leftDistance = renderedPositionDistanceSquared(
            left.position,
            preference.pagePoint
          )
          const rightDistance = renderedPositionDistanceSquared(
            right.position,
            preference.pagePoint
          )
          return leftDistance - rightDistance || left.index - right.index
        })
        .map(({ position }) => position)
    : positions

  return collapseRenderedCaretOccurrenceAliases(prioritized, hasPhysicalPreference)
}

export function prioritizeRenderedSelectionBoxesForPoint({
  boxes,
  preference,
  selectedRange,
  workspaceRootPath,
  allowRangeTransfer = false
}: {
  boxes: RenderedSelectionBox[]
  preference: DocumentRenderedPositionPreference | null
  selectedRange: SourceRange
  workspaceRootPath: string
  allowRangeTransfer?: boolean
}): RenderedSelectionBox[] {
  if (
    !preference ||
    preference.workspaceRootPath !== workspaceRootPath ||
    selectedRange.start.offset === selectedRange.end.offset ||
    (
      !allowRangeTransfer &&
      !doesRenderedPreferenceBelongToRange(preference, selectedRange)
    )
  ) {
    return boxes
  }

  return boxes
    .map((box, index) => ({ box, index }))
    .sort((left, right) => {
      const leftPageRank = Math.abs(left.box.pageIndex - preference.pageIndex)
      const rightPageRank = Math.abs(right.box.pageIndex - preference.pageIndex)
      if (leftPageRank !== rightPageRank) return leftPageRank - rightPageRank

      const leftDistance = renderedSelectionBoxDistanceSquared(
        left.box,
        preference.pagePoint
      )
      const rightDistance = renderedSelectionBoxDistanceSquared(
        right.box,
        preference.pagePoint
      )
      return leftDistance - rightDistance || left.index - right.index
    })
    .map(({ box }) => box)
}

function updateDocumentRenderedPositionPreference({
  preference,
  primaryPosition,
  selectedRange,
  workspaceRootPath,
  renderGeneration,
  sourceRevision
}: {
  preference: DocumentRenderedPositionPreference | null
  primaryPosition: RenderedPosition | null
  selectedRange: SourceRange
  workspaceRootPath: string
  renderGeneration: number
  sourceRevision: number
}): DocumentRenderedPositionPreference | null {
  if (
    !preference ||
    !primaryPosition ||
    preference.workspaceRootPath !== workspaceRootPath ||
    preference.filePath !== selectedRange.filePath ||
    selectedRange.start.offset !== selectedRange.end.offset
  ) {
    return preference
  }

  return {
    ...preference,
    workspaceRootPath,
    filePath: selectedRange.filePath,
    offset: selectedRange.start.offset,
    pageIndex: primaryPosition.pageIndex,
    pagePoint: {
      x: primaryPosition.x,
      y: primaryPosition.y - primaryPosition.height / 2
    },
    renderGeneration,
    sourceRevision,
    ...(preference.verticalNavigation &&
      preference.offset === selectedRange.start.offset &&
      preference.sourceRevision === sourceRevision
      ? {
          verticalNavigation: {
            origin: {
              pageIndex: primaryPosition.pageIndex,
              x: primaryPosition.x,
              y: primaryPosition.y,
              height: primaryPosition.height
            },
            preferredX: preference.verticalNavigation.preferredX
          }
        }
      : { verticalNavigation: undefined })
  }
}

function updateDocumentRenderedSelectionPreference({
  preference,
  primaryBox,
  selectedRange,
  workspaceRootPath,
  renderGeneration,
  sourceRevision,
  allowRangeTransfer
}: {
  preference: DocumentRenderedPositionPreference | null
  primaryBox: RenderedSelectionBox | null
  selectedRange: SourceRange
  workspaceRootPath: string
  renderGeneration: number
  sourceRevision: number
  allowRangeTransfer: boolean
}): DocumentRenderedPositionPreference | null {
  const preferenceBelongsToRange = Boolean(
    preference && doesRenderedPreferenceBelongToRange(preference, selectedRange)
  )
  if (
    !preference ||
    !primaryBox ||
    preference.workspaceRootPath !== workspaceRootPath ||
    (!allowRangeTransfer && !preferenceBelongsToRange)
  ) {
    return preference
  }

  return {
    ...preference,
    filePath: selectedRange.filePath,
    offset: preferenceBelongsToRange
      ? preference.offset
      : Math.min(selectedRange.start.offset, selectedRange.end.offset),
    pageIndex: primaryBox.pageIndex,
    pagePoint: {
      x: primaryBox.x + primaryBox.width / 2,
      y: primaryBox.y - primaryBox.height / 2
    },
    renderGeneration,
    sourceRevision
  }
}

function doesRenderedPreferenceBelongToRange(
  preference: DocumentRenderedPositionPreference,
  selectedRange: SourceRange
): boolean {
  if (preference.filePath !== selectedRange.filePath) return false
  if (selectedRange.start.offset === selectedRange.end.offset) return true

  const start = Math.min(selectedRange.start.offset, selectedRange.end.offset)
  const end = Math.max(selectedRange.start.offset, selectedRange.end.offset)
  return start <= preference.offset && preference.offset <= end
}

function renderedPositionDistanceSquared(
  position: RenderedPosition,
  point: { x: number; y: number }
): number {
  const deltaX = position.x - point.x
  const deltaY = position.y - position.height / 2 - point.y
  return deltaX * deltaX + deltaY * deltaY
}

function renderedSelectionBoxDistanceSquared(
  box: RenderedSelectionBox,
  point: { x: number; y: number }
): number {
  const deltaX = box.x + box.width / 2 - point.x
  const deltaY = box.y - box.height / 2 - point.y
  return deltaX * deltaX + deltaY * deltaY
}

export interface SourceDocumentMirrorRequest {
  workspaceRootPath: string
  filePath: string
  source: string
  range: SourceRange
}

export interface SourceDocumentMirrorFeedback {
  positions: RenderedPosition[]
  selectionBoxes: RenderedSelectionBox[]
}

const EMPTY_SOURCE_DOCUMENT_MIRROR_FEEDBACK: SourceDocumentMirrorFeedback = {
  positions: [],
  selectionBoxes: []
}

type SourceDocumentMirrorProvider = Pick<
  TylinaApi['documentIntelligence'],
  'renderedPositionsForSourceOffset' | 'renderedSelectionBoxesForSourceRange'
>

export function createSourceDocumentMirrorRequest({
  workspaceRootPath,
  filePath,
  source,
  selection
}: {
  workspaceRootPath: string
  filePath: string
  source: string
  selection: SourceSelection
}): SourceDocumentMirrorRequest | null {
  if (!filePath.endsWith('.typ')) return null
  const range = createSourceRangeForSelection({
    source,
    mainFilePath: filePath,
    selection
  })
  return range ? { workspaceRootPath, filePath, source, range } : null
}

export function canResolveSourceDocumentMirror(
  state: EditorState,
  request: SourceDocumentMirrorRequest
): boolean {
  return (
    (state.mode === 'split' || state.mode === 'source') &&
    state.activeEditingSurface === 'source' &&
    state.sourceLensPreview === null &&
    state.documentNodeDragPreview === null &&
    state.documentComposition === null &&
    state.documentAnchor === null &&
    state.compileStatus === 'success' &&
    state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === state.workspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === state.workspace.renderGeneration &&
    request.workspaceRootPath === state.workspace.rootPath &&
    state.workspace.files[request.filePath]?.contents === request.source
  )
}

export async function resolveSourceDocumentMirrorFeedback(
  provider: SourceDocumentMirrorProvider,
  state: EditorState,
  request: SourceDocumentMirrorRequest,
  preference: DocumentRenderedPositionPreference | null = null
): Promise<SourceDocumentMirrorFeedback> {
  if (request.range.start.offset === request.range.end.offset) {
    const positions = await provider.renderedPositionsForSourceOffset({
      workspace: createWorkspaceProviderInput(state.workspace),
      filePath: request.filePath,
      offset: request.range.start.offset
    })
    return {
      positions: prioritizeRenderedPositionsForPoint({
        positions: positions.filter((position) => position.kind === 'text'),
        preference,
        selectedRange: request.range,
        workspaceRootPath: request.workspaceRootPath,
        renderGeneration: state.workspace.renderGeneration,
        sourceRevision: state.workspace.sourceRevision
      }),
      selectionBoxes: []
    }
  }

  const selectionBoxes = await provider.renderedSelectionBoxesForSourceRange({
    workspace: createWorkspaceProviderInput(state.workspace),
    filePath: request.filePath,
    startOffset: request.range.start.offset,
    endOffset: request.range.end.offset
  })
  return {
    positions: [],
    selectionBoxes: prioritizeRenderedSelectionBoxesForPoint({
      boxes: selectionBoxes,
      preference,
      selectedRange: request.range,
      workspaceRootPath: request.workspaceRootPath,
      allowRangeTransfer: true
    })
  }
}

export function useSourceDocumentMirrorFeedback({
  documentIntelligence,
  editorState
}: {
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  editorState: EditorState
}): {
  feedback: SourceDocumentMirrorFeedback
  revealKey: string | null
  recordSourceSelection(filePath: string, source: string, selection: SourceSelection): void
} {
  const [request, setRequest] = useState<SourceDocumentMirrorRequest | null>(null)
  const [feedback, setFeedback] = useState<SourceDocumentMirrorFeedback>(
    EMPTY_SOURCE_DOCUMENT_MIRROR_FEEDBACK
  )
  const retainedPhysicalPreferenceRef =
    useRef<DocumentRenderedPositionPreference | null>(null)
  const workspaceRootPath = editorState.workspace.rootPath
  const documentPrimaryPosition = editorState.selectedRenderedPositions[0]
  const documentPrimaryBox = editorState.selectedRenderedSelectionBoxes[0]
  if (
    editorState.activeEditingSurface === 'document' &&
    editorState.selectedSourceRange &&
    (documentPrimaryPosition || documentPrimaryBox)
  ) {
    retainedPhysicalPreferenceRef.current = createDocumentFeedbackPreference({
      state: editorState,
      range: editorState.selectedSourceRange,
      position: documentPrimaryPosition,
      box: documentPrimaryBox
    })
  }

  const recordSourceSelection = useCallback((
    filePath: string,
    source: string,
    selection: SourceSelection
  ): void => {
    setRequest(createSourceDocumentMirrorRequest({
      workspaceRootPath,
      filePath,
      source,
      selection
    }))
  }, [workspaceRootPath])

  useEffect(() => {
    if (
      !documentIntelligence ||
      !request ||
      !canResolveSourceDocumentMirror(editorState, request)
    ) {
      setFeedback((current) =>
        current.positions.length === 0 && current.selectionBoxes.length === 0
          ? current
          : EMPTY_SOURCE_DOCUMENT_MIRROR_FEEDBACK
      )
      return
    }

    let cancelled = false
    setFeedback(EMPTY_SOURCE_DOCUMENT_MIRROR_FEEDBACK)
    void resolveSourceDocumentMirrorFeedback(
      documentIntelligence,
      editorState,
      request,
      retainedPhysicalPreferenceRef.current
    )
      .then((nextFeedback) => {
        if (cancelled) return
        setFeedback(nextFeedback)
        const position = nextFeedback.positions[0]
        const box = nextFeedback.selectionBoxes[0]
        if (position || box) {
          retainedPhysicalPreferenceRef.current = createDocumentFeedbackPreference({
            state: editorState,
            range: request.range,
            position,
            box
          })
        }
      })
      .catch(() => {
        if (!cancelled) setFeedback(EMPTY_SOURCE_DOCUMENT_MIRROR_FEEDBACK)
      })

    return () => {
      cancelled = true
    }
  }, [
    documentIntelligence,
    request,
    editorState.mode,
    editorState.activeEditingSurface,
    editorState.compileStatus,
    editorState.preview.kind,
    editorState.preview.snapshot.sourceRevision,
    editorState.preview.snapshot.renderGeneration,
    editorState.workspace.rootPath,
    editorState.workspace.sourceRevision,
    editorState.workspace.renderGeneration,
    editorState.workspace.files
  ])

  return {
    feedback,
    revealKey: request ? createSourceDocumentMirrorRevealKey(request) : null,
    recordSourceSelection
  }
}

function createDocumentFeedbackPreference({
  state,
  range,
  position,
  box
}: {
  state: EditorState
  range: SourceRange
  position?: RenderedPosition
  box?: RenderedSelectionBox
}): DocumentRenderedPositionPreference {
  return {
    workspaceRootPath: state.workspace.rootPath,
    filePath: range.filePath,
    offset: range.start.offset,
    pageIndex: position?.pageIndex ?? box!.pageIndex,
    pagePoint: position
      ? { x: position.x, y: position.y - position.height / 2 }
      : { x: box!.x + box!.width / 2, y: box!.y - box!.height / 2 },
    renderGeneration: state.workspace.renderGeneration,
    sourceRevision: state.workspace.sourceRevision
  }
}

function createSourceDocumentMirrorRevealKey(
  request: SourceDocumentMirrorRequest
): string {
  return JSON.stringify([
    'source',
    request.workspaceRootPath,
    request.filePath,
    request.range.start.offset,
    request.range.end.offset
  ])
}
