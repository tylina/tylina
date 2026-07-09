import {
  type DocumentTarget,
  type DocumentTargetContext,
  type SourceRange,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type { RenderedPosition } from '../../../shared/document-intelligence'
import {
  createCollapsedSourceRange,
  nextDocumentWordBoundaryOffset,
  nextSourceOffset,
  previousDocumentWordBoundaryOffset,
  previousSourceOffset,
  sourceOffsetOnAdjacentLine
} from './source-text'
import {
  createPageOverlayCaretBox,
  createPageOverlaySelectionBox,
  createPagePointFromClientPoint,
  createRenderedSelectionBoxes,
  createSourceLensOverlayAnchor,
  type RenderedSelectionBox
} from './rendered-overlay'
import {
  createSelectedSourceText,
  createSelectedWorkspaceSourceText,
  createSourcePaneSelectionScrollTop,
  createSourcePaneState,
  createSourceRangeForSelection,
  createSourceSelectionForRange,
  type SourceSelection
} from './source-pane'
import {
  isDocumentAnchorPreviewPatch,
  isDocumentCompositionPreviewPatch
} from './pending-source-patch'
import {
  createCompileErrorSummary,
  createEditorCompileDelayMs,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createRenderedHitForPagePoint
} from './state/compile'
import {
  applyEditorSourcePatch,
  applyEditorSourceResult
} from './state/source-result'
import {
  applyDocumentBackspace,
  applyDocumentDelete,
  applyDocumentSourceReplacement,
  createDocumentAnchorPreviewSource,
  createDocumentPlaceholderAnchorPreviewSource,
  createEditableDocumentSelection,
  isDocumentEditingSurfaceActive
} from './state/document-editing'
import { markDocumentAnchorPreviewCompileFailed } from './state/status'
import { createPendingSourcePatchAfterClearingDocumentAnchor } from './state/pending-anchor'
import { applySelectedSourceRange } from './state/source-selection'
import {
  cloneSourceRange,
  isCollapsedSourceRange,
  isSameSourceRange
} from './source-range'
import type {
  DocumentArrowDirection,
  DocumentDeletionDirection,
  DocumentInvisibleSourceTarget,
  DocumentMoveGranularity,
  DocumentProviderCoarseTarget,
  DocumentStructureSelectionReturnTarget,
  DocumentTargetMoveIntent,
  EditorState,
  PendingSourcePatch
} from './types'
export {
  createDocumentWhitespaceHint,
  type DocumentWhitespaceHint
} from '../document/whitespace-hint'
export {
  createPageOverlayCaretBox,
  createPageOverlayPoint,
  createPageOverlaySelectionBox,
  createPagePointFromClientPoint,
  createRenderedSelectionBoxes,
  createSourceLensOverlayAnchor
} from './rendered-overlay'
export type {
  PageOverlayCaretBox,
  PageOverlayPoint,
  PageOverlaySelectionBox,
  PageRect,
  RenderedSelectionBox,
  SourceLensHorizontalPlacement,
  SourceLensOverlayAnchor,
  SourceLensVerticalPlacement
} from './rendered-overlay'
export {
  createSelectedSourceText,
  createSelectedWorkspaceSourceText,
  createSourcePaneSelectionScrollTop,
  createSourcePaneState,
  createSourceRangeBetweenSourceRanges,
  createSourceRangeForSelection,
  createSourceSelectionForRange
} from './source-pane'
export type {
  SourcePaneSelectionScrollMetrics,
  SourcePaneState,
  SourceSelection
} from './source-pane'
export type {
  IncrementalSvgRenderPage,
  IncrementalSvgRenderStateResult,
  PreviewKind,
  PreviewState
} from './preview-state'
export type {
  CompileStatus,
  DocumentAnchorPreviewPatch,
  DocumentArrowDirection,
  DocumentCompositionPreviewPatch,
  DocumentDeletionDirection,
  DocumentInvisibleSourceTarget,
  DocumentMoveGranularity,
  DocumentProviderCoarseTarget,
  DocumentStructureSelectionOriginKind,
  DocumentStructureSelectionReturnTarget,
  DocumentTargetMoveIntent,
  EditingSurface,
  EditorState,
  Mode,
  PendingDocumentSourcePatch,
  PendingSourcePatch,
  SourceLensPreviewPatch
} from './types'
export {
  DEFAULT_MAIN_FILE_PATH,
  createInitialEditorState,
  createInitialEditorStateFromWorkspace,
  createInitialLoadingEditorState,
  createInitialLoadingEditorStateFromWorkspace,
  initialSource
} from './initial-state'
export {
  TYLINA_RENDERED_EVENT,
  createRenderedEventDetail,
  createTestModeSnapshot,
  emitRenderedEvent
} from './rendered-event'
export type { TestModeSnapshot } from './rendered-event'
export {
  SOURCE_LENS_PREVIEW_DEBOUNCE_MS,
  createCompileErrorSummary,
  createEditorCompileDelayMs,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createRenderedHitForPagePoint
} from './state/compile'
export { applyEditorHistoryRedo, applyEditorHistoryUndo } from './state/history'
export {
  applyDocumentDoubleClickSelection,
  applyDocumentDragSelection,
  applyDocumentShiftClickSelection,
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  canApplyResolvedDocumentDragSelection
} from './state/document-selection'
export {
  applyIncrementalSvgRenderResult,
  applyRenderedSvgPages
} from './state/rendered'
export {
  applySelectedSourceRange,
  applySourceEditorSelection
} from './state/source-selection'
export {
  applySourceLensPreviewDraft,
  cancelSourceLensPreviewDraft,
  commitSourceLensPreviewDraft
} from './state/source-lens'
export {
  applyDocumentBackspace,
  applyDocumentCompositionCancel,
  applyDocumentCompositionCommit,
  applyDocumentCompositionPreview,
  applyDocumentCut,
  applyDocumentDelete,
  applyDocumentInsertLineBelow,
  applyDocumentPaste,
  applyDocumentTextInput
} from './state/document-editing'
export {
  openEditorSourceFile,
  switchEditorWorkspaceMainFile,
  updateEditorSource,
  updateEditorSourceFile
} from './state/source-file'
export {
  activateDocumentEditingSurface,
  activateSourceEditingSurface,
  setEditorMode
} from './state/mode'
export { markEditorCompileFailed, markEditorCompiling } from './state/status'

export function createDocumentCaretMoveTargetRange(
  state: EditorState,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity = 'character'
): SourceRange | null {
  if (state.documentInvisibleSourceTarget && isDocumentEditingSurfaceActive(state)) {
    return createDocumentTargetBoundaryMoveRange(
      state,
      state.documentInvisibleSourceTarget.range,
      direction
    )
  }

  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return null
  }

  if (
    selection.start !== selection.end &&
    state.documentStructureSelectionReturnTarget &&
    isOppositeDocumentArrowDirection(
      direction,
      state.documentStructureSelectionReturnTarget.enteredByDirection
    )
  ) {
    return cloneSourceRange(state.documentStructureSelectionReturnTarget.originRange)
  }

  const offset = createDocumentCaretMoveOffset(
    state.source,
    selection,
    direction,
    granularity
  )

  return createCollapsedSourceRange({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    offset
  })
}

function createDocumentTargetBoundaryMoveRange(
  state: EditorState,
  range: SourceRange,
  direction: DocumentArrowDirection
): SourceRange | null {
  const selection = createSourceSelectionForRange({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    selectedSourceRange: range
  })
  if (!selection) {
    return null
  }

  return createCollapsedSourceRange({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    offset:
      direction === 'left' || direction === 'up'
        ? previousSourceOffset(state.source, selection.start)
        : nextSourceOffset(state.source, selection.end)
  })
}

export function createDocumentTargetMoveContext(
  state: EditorState,
  direction: DocumentArrowDirection
): DocumentTargetContext | undefined {
  const selection = createEditableDocumentSelection(state)
  const returnTarget = state.documentStructureSelectionReturnTarget
  if (!selection || selection.start === selection.end || !returnTarget) {
    return undefined
  }

  if (returnTarget.enteredByDirection !== direction) {
    return undefined
  }

  const originRange =
    returnTarget.originRange.filePath === state.workspace.mainFilePath
      ? returnTarget.originRange
      : null

  return {
    selectedStartOffset: selection.start,
    selectedEndOffset: selection.end,
    originStartOffset: originRange?.start.offset ?? null,
    originEndOffset: originRange?.end.offset ?? null,
    direction
  }
}

export function createDocumentTargetMoveIntent({
  candidateRange,
  direction,
  target
}: {
  candidateRange: SourceRange
  direction: DocumentArrowDirection
  target: DocumentTarget | null
}): DocumentTargetMoveIntent {
  if (!target) {
    return {
      kind: 'placeholder-anchor',
      range: candidateRange
    }
  }

  if (target.kind === 'text') {
    return {
      kind: 'text-caret',
      range: target.range
    }
  }

  if (target.kind === 'invisibleSource') {
    return {
      kind: 'invisible-source',
      range: target.range,
      returnRange: candidateRange,
      fromDirection: direction
    }
  }

  if (target.kind === 'providerCoarse') {
    return {
      kind: 'provider-coarse',
      range: target.range,
      returnRange: candidateRange,
      fromDirection: direction
    }
  }

  return {
    kind: 'visible-structure',
    range: target.range,
    returnRange: candidateRange,
    fromDirection: direction
  }
}

export function createDocumentTargetMoveWorkspace(state: EditorState): WorkspaceState {
  return isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
    ? createCanonicalDocumentTargetWorkspace(state)
    : createEditorCompileWorkspace(state)
}

function createCanonicalDocumentTargetWorkspace(state: EditorState): WorkspaceState {
  const mainFile = state.workspace.files[state.workspace.mainFilePath]
  if (mainFile?.contents === state.source) {
    return state.workspace
  }

  return {
    ...state.workspace,
    files: {
      ...state.workspace.files,
      [state.workspace.mainFilePath]: {
        path: state.workspace.mainFilePath,
        contents: state.source
      }
    },
    sourceRevision: state.workspace.sourceRevision + 1
  }
}

export function createDocumentDeletionTargetProbeRange(
  state: EditorState,
  direction: DocumentDeletionDirection
): SourceRange | null {
  const selection = createEditableDocumentSelection(state)
  if (!selection || selection.start !== selection.end) {
    return null
  }

  if (direction === 'backspace') {
    if (selection.start === 0) {
      return null
    }

    return createCollapsedSourceRange({
      source: state.source,
      mainFilePath: state.workspace.mainFilePath,
      offset: previousSourceOffset(state.source, selection.start)
    })
  }

  if (selection.end === state.source.length) {
    return null
  }

  return createCollapsedSourceRange({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    offset: nextSourceOffset(state.source, selection.end)
  })
}

export function createDocumentDeletionTargetContext(
  state: EditorState,
  direction: DocumentDeletionDirection
): DocumentTargetContext | undefined {
  const selection = createEditableDocumentSelection(state)
  if (!selection || selection.start !== selection.end) {
    return undefined
  }

  return {
    selectedStartOffset: selection.start,
    selectedEndOffset: selection.end,
    originStartOffset: null,
    originEndOffset: null,
    direction: direction === 'backspace' ? 'left' : 'right',
    intent: 'delete'
  }
}

export function applyDocumentDeletionTargetResolution(
  state: EditorState,
  direction: DocumentDeletionDirection,
  target: DocumentTarget | null
): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (
    !selection ||
    selection.start !== selection.end ||
    !target ||
    target.kind === 'text'
  ) {
    return direction === 'backspace' ? applyDocumentBackspace(state) : applyDocumentDelete(state)
  }

  const selectedSourceRange =
    state.selectedSourceRange ??
    createCollapsedSourceRange({
      source: state.source,
      mainFilePath: state.workspace.mainFilePath,
      offset: selection.start
    })
  const enteredByDirection: DocumentArrowDirection =
    direction === 'backspace' ? 'left' : 'right'

  if (target.kind === 'invisibleSource') {
    return applyDocumentInvisibleSourceRange(state, target.range, {
      enteredByDirection,
      range: target.range,
      returnRange: selectedSourceRange
    })
  }

  return applyDocumentStructureSelectionRange(
    state,
    target.range,
    createDocumentStructureSelectionOrigin(state, enteredByDirection, selectedSourceRange)
  )
}

export function canApplyDocumentTargetMoveResolution(
  currentState: EditorState,
  {
    requestKey,
    workspace,
    previousRange
  }: {
    requestKey: string
    workspace: WorkspaceState
    previousRange: SourceRange | null
  }
): boolean {
  const currentWorkspace = createDocumentTargetMoveWorkspace(currentState)
  const hasResolvableDocumentSurface =
    currentState.compileStatus === 'success' ||
    isDocumentAnchorPreviewPatch(currentState.pendingSourcePatch)

  return (
    createEditorCompileRequestKey(currentState) === requestKey &&
    currentWorkspace.renderGeneration === workspace.renderGeneration &&
    currentWorkspace.sourceRevision === workspace.sourceRevision &&
    hasResolvableDocumentSurface &&
    currentState.preview.kind === 'typst' &&
    (!previousRange || isSameSourceRange(currentState.selectedSourceRange, previousRange))
  )
}

export function applyDocumentTargetMoveIntent(
  state: EditorState,
  intent: DocumentTargetMoveIntent
): EditorState | null {
  switch (intent.kind) {
    case 'text-caret':
      if (isSameSourceRange(state.selectedSourceRange, intent.range)) {
        return state
      }

      return applyDocumentTextCaretRange(state, intent.range)
    case 'placeholder-anchor':
      if (
        isSameSourceRange(state.selectedSourceRange, intent.range) &&
        hasActiveDocumentFeedback(state)
      ) {
        return state
      }

      return applyDocumentPlaceholderAnchorRange(state, intent.range)
    case 'visible-structure':
      if (isSameSourceRange(state.selectedSourceRange, intent.range)) {
        const origin = state.documentStructureSelectionReturnTarget
        if (
          origin &&
          isOppositeDocumentArrowDirection(intent.fromDirection, origin.enteredByDirection)
        ) {
          return applyDocumentSelectionOriginRange(state, origin)
        }

        return applyDocumentPlaceholderAnchorRange(state, intent.returnRange)
      }

      return applyDocumentStructureSelectionRange(
        state,
        intent.range,
        createDocumentStructureSelectionOrigin(state, intent.fromDirection, intent.returnRange)
      )
    case 'invisible-source':
      return applyDocumentInvisibleSourceRange(state, intent.range, {
        enteredByDirection: intent.fromDirection,
        range: intent.range,
        returnRange: intent.returnRange
      })
    case 'provider-coarse':
      return applyDocumentProviderCoarseRange(state, intent.range, {
        enteredByDirection: intent.fromDirection,
        range: intent.range,
        returnRange: intent.returnRange
      })
  }
}

function hasActiveDocumentFeedback(state: EditorState): boolean {
  return (
    state.selectedRenderedPositions.length > 0 ||
    state.selectedRenderedSelectionBoxes.length > 0 ||
    state.documentInvisibleSourceTarget !== null ||
    state.documentProviderCoarseTarget !== null ||
    isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
  )
}

function createDocumentStructureSelectionOrigin(
  state: EditorState,
  enteredByDirection: DocumentArrowDirection,
  fallbackOriginRange: SourceRange
): DocumentStructureSelectionReturnTarget {
  const originRange = cloneSourceRange(state.selectedSourceRange ?? fallbackOriginRange)
  const originKind =
    isDocumentAnchorPreviewPatch(state.pendingSourcePatch) &&
    isSameSourceRange(state.pendingSourcePatch.selectedSourceRange, originRange)
      ? 'placeholder-anchor'
      : isCollapsedSourceRange(originRange)
        ? 'text-caret'
        : 'source-range'

  return {
    enteredByDirection,
    originKind,
    originRange
  }
}

function applyDocumentSelectionOriginRange(
  state: EditorState,
  origin: DocumentStructureSelectionReturnTarget
): EditorState {
  if (origin.originKind === 'placeholder-anchor') {
    return applyDocumentPlaceholderAnchorRange(state, origin.originRange)
  }

  if (origin.originKind === 'text-caret') {
    return applyDocumentTextCaretRange(state, origin.originRange)
  }

  return {
    ...applySelectedSourceRange(state, origin.originRange),
    documentStructureSelectionReturnTarget: null
  }
}

export function applyDocumentCaretMove(
  state: EditorState,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity = 'character'
): EditorState {
  const selectedSourceRange = createDocumentCaretMoveTargetRange(
    state,
    direction,
    granularity
  )
  if (!selectedSourceRange) {
    return state
  }

  if (
    isSameSourceRange(state.selectedSourceRange, selectedSourceRange) &&
    hasActiveDocumentFeedback(state)
  ) {
    return state
  }

  return applyDocumentTargetCaretRange(state, selectedSourceRange)
}

export function applyDocumentProviderMissPlaceholderAnchor(state: EditorState): EditorState {
  if (!isDocumentEditingSurfaceActive(state) || state.source.length > 0) {
    return state
  }

  return applyDocumentPlaceholderAnchorRange(
    state,
    createCollapsedSourceRange({
      source: state.source,
      mainFilePath: state.workspace.mainFilePath,
      offset: 0
    })
  )
}

export function applyDocumentStructureSelectionRange(
  state: EditorState,
  selectedSourceRange: SourceRange,
  returnTarget: DocumentStructureSelectionReturnTarget
): EditorState {
  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: {
      enteredByDirection: returnTarget.enteredByDirection,
      originKind: returnTarget.originKind,
      originRange: cloneSourceRange(returnTarget.originRange)
    },
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function applyDocumentInvisibleSourceRange(
  state: EditorState,
  selectedSourceRange: SourceRange,
  target: Omit<DocumentInvisibleSourceTarget, 'anchorBoxes'>
): EditorState {
  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: {
      enteredByDirection: target.enteredByDirection,
      range: cloneSourceRange(target.range),
      returnRange: cloneSourceRange(target.returnRange),
      anchorBoxes: createDocumentTargetAnchorBoxes(state)
    },
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function applyDocumentProviderCoarseRange(
  state: EditorState,
  selectedSourceRange: SourceRange,
  target: Omit<DocumentProviderCoarseTarget, 'anchorBoxes'>
): EditorState {
  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: {
      enteredByDirection: target.enteredByDirection,
      range: cloneSourceRange(target.range),
      returnRange: cloneSourceRange(target.returnRange),
      anchorBoxes: createDocumentTargetAnchorBoxes(state)
    },
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function createDocumentTargetAnchorBoxes(state: EditorState): RenderedSelectionBox[] {
  if (state.selectedRenderedSelectionBoxes.length > 0) {
    return state.selectedRenderedSelectionBoxes.map((box) => ({ ...box }))
  }

  return state.selectedRenderedPositions.map((position) => ({
    pageIndex: position.pageIndex,
    x: position.x,
    y: position.y,
    width: 2,
    height: position.height
  }))
}

export function applyDocumentSelectionMove(
  state: EditorState,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity = 'character'
): EditorState {
  const selection = createEditableDocumentSelection(state)
  if (!selection) {
    return state
  }

  const anchorOffset =
    state.documentSelectionAnchorOffset ??
    (isBackwardDocumentArrowDirection(direction) ? selection.end : selection.start)
  const focusOffset =
    state.documentSelectionFocusOffset ??
    (isBackwardDocumentArrowDirection(direction) ? selection.start : selection.end)
  const nextFocusOffset = createDocumentSelectionMoveFocusOffset(
    state.source,
    focusOffset,
    direction,
    granularity
  )
  const selectedSourceRange = createSourceRangeForSelection({
    source: state.source,
    mainFilePath: state.workspace.mainFilePath,
    selection: {
      start: Math.min(anchorOffset, nextFocusOffset),
      end: Math.max(anchorOffset, nextFocusOffset)
    }
  })

  return {
    ...state,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    selectedSourceRange,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: anchorOffset,
    documentSelectionFocusOffset: nextFocusOffset,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function isBackwardDocumentArrowDirection(direction: DocumentArrowDirection): boolean {
  return direction === 'left' || direction === 'up'
}

function isOppositeDocumentArrowDirection(
  direction: DocumentArrowDirection,
  previousDirection: DocumentArrowDirection
): boolean {
  return (
    (direction === 'left' && previousDirection === 'right') ||
    (direction === 'right' && previousDirection === 'left') ||
    (direction === 'up' && previousDirection === 'down') ||
    (direction === 'down' && previousDirection === 'up')
  )
}

function createDocumentSelectionMoveFocusOffset(
  source: string,
  focusOffset: number,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity
): number {
  if (direction === 'left') {
    return granularity === 'word'
      ? previousDocumentWordBoundaryOffset(source, focusOffset)
      : previousSourceOffset(source, focusOffset)
  }

  if (direction === 'right') {
    return granularity === 'word'
      ? nextDocumentWordBoundaryOffset(source, focusOffset)
      : nextSourceOffset(source, focusOffset)
  }

  return sourceOffsetOnAdjacentLine(source, focusOffset, direction)
}

function createDocumentCaretMoveOffset(
  source: string,
  selection: SourceSelection,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity
): number {
  if (selection.start !== selection.end) {
    return direction === 'left' || direction === 'up' ? selection.start : selection.end
  }

  if (direction === 'left') {
    return granularity === 'word'
      ? previousDocumentWordBoundaryOffset(source, selection.start)
      : previousSourceOffset(source, selection.start)
  }

  if (direction === 'right') {
    return granularity === 'word'
      ? nextDocumentWordBoundaryOffset(source, selection.end)
      : nextSourceOffset(source, selection.end)
  }

  return sourceOffsetOnAdjacentLine(source, selection.start, direction)
}

export function applySelectedRenderedPositions(
  state: EditorState,
  selectedRenderedPositions: RenderedPosition[]
): EditorState {
  if (
    selectedRenderedPositions.length === 0 &&
    isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
  ) {
    return markDocumentAnchorPreviewCompileFailed(
      state,
      state.pendingSourcePatch,
      'no rendered text caret positions for placeholder anchor'
    )
  }

  return {
    ...state,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    selectedRenderedPositions: selectedRenderedPositions.map((position) => ({ ...position })),
    selectedRenderedSelectionBoxes: []
  }
}

export function applyDocumentCaretMappingResult(
  state: EditorState,
  result:
    | { kind: 'positions'; positions: RenderedPosition[] }
    | { kind: 'target'; target: DocumentTarget | null }
): EditorState {
  if (result.kind === 'positions') {
    return applySelectedRenderedPositions(state, result.positions)
  }

  if (!state.selectedSourceRange || !isCollapsedSourceRange(state.selectedSourceRange)) {
    return state
  }

  return (
    applyDocumentTargetMoveIntent(
      state,
      createDocumentTargetMoveIntent({
        candidateRange: state.selectedSourceRange,
        direction: 'right',
        target: result.target
      })
    ) ?? state
  )
}

export function applySelectedRenderedSelectionBoxes(
  state: EditorState,
  selectedRenderedSelectionBoxes: RenderedSelectionBox[]
): EditorState {
  if (state.documentInvisibleSourceTarget) {
    return {
      ...state,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    }
  }

  const whitespaceAnchorRange = createWhitespaceSelectionPlaceholderAnchorRange(
    state,
    selectedRenderedSelectionBoxes
  )
  if (whitespaceAnchorRange) {
    return applyDocumentPlaceholderAnchorRange(state, whitespaceAnchorRange)
  }

  return {
    ...state,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: selectedRenderedSelectionBoxes.map((box) => ({ ...box }))
  }
}

function createWhitespaceSelectionPlaceholderAnchorRange(
  state: EditorState,
  selectedRenderedSelectionBoxes: RenderedSelectionBox[]
): SourceRange | null {
  if (selectedRenderedSelectionBoxes.length > 0 || !state.selectedSourceRange) {
    return null
  }

  const selection = createEditableDocumentSelection(state)
  if (!selection || selection.start === selection.end) {
    return null
  }

  const source = state.workspace.files[state.selectedSourceRange.filePath]?.contents
  if (
    source === undefined ||
    state.selectedSourceRange.filePath !== state.workspace.mainFilePath ||
    source.slice(selection.start, selection.end).trim().length > 0
  ) {
    return null
  }

  const offset = Math.min(
    Math.max(state.documentSelectionFocusOffset ?? selection.end, 0),
    source.length
  )
  return createCollapsedSourceRange({
    source,
    mainFilePath: state.workspace.mainFilePath,
    offset
  })
}

export function shouldRenderDocumentSourceSelectionRange(
  range: SourceRange,
  source: string
): boolean {
  if (isCollapsedSourceRange(range)) {
    return false
  }

  return !isInvisibleWhitespaceRange(range, source)
}

function isInvisibleWhitespaceRange(range: SourceRange, source: string): boolean {
  const start = Math.min(range.start.offset, range.end.offset)
  const end = Math.max(range.start.offset, range.end.offset)
  return start < end && source.slice(start, end).trim().length === 0
}

export function shouldOpenDocumentSelectionLensOnEnter(state: EditorState): boolean {
  if (!state.selectedSourceRange || isCollapsedSourceRange(state.selectedSourceRange)) {
    return false
  }

  return state.selectedRenderedSelectionBoxes.length > 0
}

export function canResolveSelectedRenderedCaret(
  state: EditorState
): state is EditorState & { selectedSourceRange: SourceRange } {
  const mappingWorkspace = createEditorCompileWorkspace(state)
  return (
    canResolveRenderedMappingForPendingSourcePatch(state.pendingSourcePatch) &&
    state.compileStatus === 'success' &&
    state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === mappingWorkspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === mappingWorkspace.renderGeneration &&
    state.selectedSourceRange !== null &&
    isCollapsedSourceRange(state.selectedSourceRange)
  )
}

export function canResolveSelectedRenderedSelection(
  state: EditorState
): state is EditorState & { selectedSourceRange: SourceRange } {
  const mappingWorkspace = createEditorCompileWorkspace(state)
  return (
    canResolveRenderedMappingForPendingSourcePatch(state.pendingSourcePatch) &&
    state.compileStatus === 'success' &&
    state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === mappingWorkspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === mappingWorkspace.renderGeneration &&
    state.selectedSourceRange !== null &&
    !isCollapsedSourceRange(state.selectedSourceRange)
  )
}

export const canResolveSelectedRenderedPositions = canResolveSelectedRenderedCaret

function canResolveRenderedMappingForPendingSourcePatch(
  pendingSourcePatch: PendingSourcePatch | null
): boolean {
  return (
    !pendingSourcePatch ||
    isDocumentCompositionPreviewPatch(pendingSourcePatch) ||
    isDocumentAnchorPreviewPatch(pendingSourcePatch)
  )
}

function applyDocumentTargetCaretRange(
  state: EditorState,
  selectedSourceRange: SourceRange
): EditorState {
  const anchorSource = createDocumentAnchorPreviewSource(state.source, selectedSourceRange)
  return {
    ...state,
    pendingSourcePatch: anchorSource
      ? {
          kind: 'document-anchor-preview',
          selectedSourceRange,
          anchorSource
        }
      : state.pendingSourcePatch?.kind === 'document-anchor-preview'
        ? null
        : state.pendingSourcePatch,
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function applyDocumentTextCaretRange(
  state: EditorState,
  selectedSourceRange: SourceRange
): EditorState {
  return {
    ...state,
    pendingSourcePatch: createPendingSourcePatchAfterClearingDocumentAnchor(
      state,
      selectedSourceRange
    ),
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

function applyDocumentPlaceholderAnchorRange(
  state: EditorState,
  selectedSourceRange: SourceRange
): EditorState {
  const anchorSource = createDocumentPlaceholderAnchorPreviewSource(
    state.source,
    selectedSourceRange
  )
  return {
    ...state,
    pendingSourcePatch: anchorSource
      ? {
          kind: 'document-anchor-preview',
          selectedSourceRange,
          anchorSource
        }
      : state.pendingSourcePatch?.kind === 'document-anchor-preview'
        ? null
        : state.pendingSourcePatch,
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}
