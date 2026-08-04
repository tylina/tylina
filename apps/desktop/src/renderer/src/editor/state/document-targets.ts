import {
  type DocumentTarget,
  type DocumentTargetContext,
  type SourceRange
} from '@tylina/document-intelligence'
import {
  createCollapsedSourceRange,
  nextSourceOffset,
  previousSourceOffset
} from '../source-text'
import type { RenderedSelectionBox } from '../rendered-overlay'
import { createSourceRangeForSelection } from '../source-pane'
import {
  createDocumentPlaceholderAnchorPreviewSource,
  createEditableDocumentSourceContext,
  createEditableDocumentSelection,
  isDocumentEditingSurfaceActive
} from './document-editing'
import { applySelectedRenderedPositions } from './rendered-feedback'
import { applySelectedSourceRange } from './source-selection'
import {
  cloneSourceRange,
  isCollapsedSourceRange,
  isSameSourceRange
} from '../source-range'
import type {
  DocumentArrowDirection,
  DocumentDeletionGranularity,
  DocumentDeletionDirection,
  DocumentInvisibleSourceTarget,
  DocumentMoveGranularity,
  DocumentProviderCoarseTarget,
  DocumentStructureSelectionReturnTarget,
  DocumentTargetMoveIntent,
  EditorState
} from '../types'
import {
  createDocumentTargetBoundaryMoveRange,
  createSelectedDocumentStructureBoundaryMoveRange
} from './document-target-boundaries'
import { canDocumentInteractWithSourceRange } from './document-interaction-scope'
import { hasActiveDocumentFeedback } from './document-feedback-invariant'
import { hasSameResolvedDocumentStructureSelection } from './document-selection'
import {
  createDocumentCaretMoveOffset,
  createDocumentSelectionMoveFocusOffset,
  isBackwardDocumentArrowDirection
} from './document-text-navigation'
import {
  createDocumentAnchorRecoveryMoveRange,
  hasSameDocumentAnchorFallbackFeedback,
  resolveDocumentAnchorFallbackFeedback
} from './document-anchor-recovery'
import { createDocumentTargetAnchorBoxes } from './document-target-feedback'

export function createDocumentCaretMoveTargetRange(
  state: EditorState,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity = 'character'
): SourceRange | null {
  const recoveryRange = createDocumentAnchorRecoveryMoveRange(
    state,
    direction,
    granularity
  )
  if (recoveryRange) return recoveryRange

  const sourceTarget =
    state.documentInvisibleSourceTarget ?? state.documentProviderCoarseTarget
  if (sourceTarget && isDocumentEditingSurfaceActive(state)) {
    return createDocumentTargetBoundaryMoveRange(
      state,
      sourceTarget.range,
      direction
    )
  }

  const structureBoundary =
    createSelectedDocumentStructureBoundaryMoveRange(state, direction)
  if (structureBoundary) return structureBoundary

  const context = createEditableDocumentSourceContext(state)
  if (!context) {
    return null
  }
  const { filePath, source, selection } = context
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
    source,
    selection,
    direction,
    granularity
  )

  return createCollapsedSourceRange({
    source,
    mainFilePath: filePath,
    offset
  })
}

export function applyDocumentStructureSelectionReturnMove(
  state: EditorState,
  direction: DocumentArrowDirection
): EditorState | null {
  const returnTarget = state.documentStructureSelectionReturnTarget
  const selection = createEditableDocumentSelection(state)
  if (
    !returnTarget ||
    !selection ||
    selection.start === selection.end ||
    !isOppositeDocumentArrowDirection(direction, returnTarget.enteredByDirection)
  ) {
    return null
  }

  return applyDocumentSelectionOriginRange(state, returnTarget)
}

export function createDocumentTargetMoveContext(
  state: EditorState,
  direction: DocumentArrowDirection
): DocumentTargetContext | undefined {
  const recovery = state.documentAnchorPageCountRecovery
  if (
    recovery &&
    (recovery.direction === undefined || recovery.direction === direction) &&
    isSameSourceRange(state.selectedSourceRange, recovery.stableRange)
  ) {
    return {
      selectedStartOffset: recovery.stableRange.start.offset,
      selectedEndOffset: recovery.stableRange.end.offset,
      originStartOffset: recovery.skippedRange.start.offset,
      originEndOffset: recovery.skippedRange.end.offset,
      direction
    }
  }

  const sourceTarget =
    state.documentInvisibleSourceTarget ?? state.documentProviderCoarseTarget
  if (
    sourceTarget &&
    sourceTarget.enteredByDirection === direction &&
    isSameSourceRange(state.selectedSourceRange, sourceTarget.range)
  ) {
    return {
      selectedStartOffset: sourceTarget.range.start.offset,
      selectedEndOffset: sourceTarget.range.end.offset,
      originStartOffset: sourceTarget.returnRange.start.offset,
      originEndOffset: sourceTarget.returnRange.end.offset,
      direction
    }
  }

  const selection = createEditableDocumentSelection(state)
  const returnTarget = state.documentStructureSelectionReturnTarget
  if (!selection) {
    return undefined
  }

  if (selection.start === selection.end) {
    return {
      selectedStartOffset: selection.start,
      selectedEndOffset: selection.end,
      originStartOffset: selection.start,
      originEndOffset: selection.end,
      direction
    }
  }

  if (!returnTarget) {
    return undefined
  }

  if (returnTarget.enteredByDirection !== direction) {
    return undefined
  }

  const originRange =
    returnTarget.originRange.filePath === state.selectedSourceRange?.filePath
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

interface DocumentTargetMoveIntentInput {
  candidateRange: SourceRange
  direction: DocumentArrowDirection
}

export function createDocumentTargetMoveIntent(
  input: DocumentTargetMoveIntentInput & { target: null }
): null
export function createDocumentTargetMoveIntent(
  input: DocumentTargetMoveIntentInput & { target: DocumentTarget }
): DocumentTargetMoveIntent
export function createDocumentTargetMoveIntent(
  input: DocumentTargetMoveIntentInput & { target: DocumentTarget | null }
): DocumentTargetMoveIntent | null
export function createDocumentTargetMoveIntent({
  candidateRange,
  direction,
  target
}: DocumentTargetMoveIntentInput & {
  target: DocumentTarget | null
}): DocumentTargetMoveIntent | null {
  if (!target) return null

  if (target.kind === 'text') {
    if (target.placeholderAnchor) {
      return {
        kind: 'placeholder-anchor',
        range: target.range,
        fromDirection: direction
      }
    }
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
      fromDirection: direction,
      ...(target.openEnded ? { openEnded: true } : {})
    }
  }

  if (target.kind === 'providerCoarse') {
    return {
      kind: 'provider-coarse',
      range: target.range,
      returnRange: candidateRange,
      fromDirection: direction,
      ...(target.openEnded ? { openEnded: true } : {})
    }
  }

  return {
    kind: 'visible-structure',
    range: target.range,
    returnRange: candidateRange,
    fromDirection: direction,
    ...(target.openEnded ? { openEnded: true } : {})
  }
}

export function createDocumentDeletionTargetProbeRange(
  state: EditorState,
  direction: DocumentDeletionDirection
): SourceRange | null {
  const context = createEditableDocumentSourceContext(state)
  if (!context || context.selection.start !== context.selection.end) {
    return null
  }
  const { filePath, source, selection } = context

  if (direction === 'backspace') {
    if (selection.start === 0) {
      return null
    }

    return createCollapsedSourceRange({
      source,
      mainFilePath: filePath,
      offset: previousSourceOffset(source, selection.start)
    })
  }

  if (selection.end === source.length) {
    return null
  }

  return createCollapsedSourceRange({
    source,
    mainFilePath: filePath,
    offset: nextSourceOffset(source, selection.end)
  })
}

export function createDocumentDeletionTargetContext(
  state: EditorState,
  direction: DocumentDeletionDirection
): DocumentTargetContext | undefined {
  const context = createEditableDocumentSourceContext(state)
  const selection = context?.selection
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
  target: DocumentTarget | null,
  granularity: DocumentDeletionGranularity = 'character',
  resolvedAnchorBoxes?: RenderedSelectionBox[]
): EditorState {
  const context = createEditableDocumentSourceContext(state)
  const selection = context?.selection
  if (
    !context ||
    !selection ||
    selection.start !== selection.end ||
    !target ||
    target.kind === 'text'
  ) {
    return state
  }

  const selectedSourceRange =
    state.selectedSourceRange ??
    createCollapsedSourceRange({
      source: context.source,
      mainFilePath: context.filePath,
      offset: selection.start
    })
  const enteredByDirection: DocumentArrowDirection =
    direction === 'backspace' ? 'left' : 'right'

  if (target.kind === 'invisibleSource') {
    return applyDocumentInvisibleSourceRange(state, target.range, {
      enteredByDirection,
      range: target.range,
      returnRange: selectedSourceRange,
      ...(target.openEnded ? { openEnded: true } : {})
    }, resolvedAnchorBoxes)
  }

  return applyDocumentStructureSelectionRange(
    state,
    target.range,
    createDocumentStructureSelectionOrigin(
      state,
      enteredByDirection,
      selectedSourceRange,
      target.openEnded
    )
  )
}

export function applyDocumentTargetMoveIntent(
  state: EditorState,
  intent: DocumentTargetMoveIntent,
  resolvedAnchorBoxes?: RenderedSelectionBox[]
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

      return applyDocumentPlaceholderAnchorRange(state, intent.range, {
        pageCountMismatchDirection: intent.fromDirection
      })
    case 'visible-structure':
      if (isSameSourceRange(state.selectedSourceRange, intent.range)) {
        const origin = state.documentStructureSelectionReturnTarget
        if (
          origin &&
          isOppositeDocumentArrowDirection(intent.fromDirection, origin.enteredByDirection)
        ) {
          return applyDocumentSelectionOriginRange(state, origin)
        }

        return applyDocumentPlaceholderAnchorRange(state, intent.returnRange, {
          pageCountMismatchDirection: intent.fromDirection
        })
      }

      return applyDocumentStructureSelectionRange(
        state,
        intent.range,
        createDocumentStructureSelectionOrigin(
          state,
          intent.fromDirection,
          intent.returnRange,
          intent.openEnded
        )
      )
    case 'invisible-source':
      if (
        state.documentInvisibleSourceTarget &&
        isSameSourceRange(state.documentInvisibleSourceTarget.range, intent.range)
      ) {
        return applyDocumentPlaceholderAnchorRange(state, intent.returnRange, {
          pageCountMismatchDirection: intent.fromDirection
        })
      }
      return applyDocumentInvisibleSourceRange(state, intent.range, {
        enteredByDirection: intent.fromDirection,
        range: intent.range,
        returnRange: intent.returnRange,
        ...(intent.openEnded ? { openEnded: true } : {})
      }, resolvedAnchorBoxes)
    case 'provider-coarse':
      if (
        state.documentProviderCoarseTarget &&
        isSameSourceRange(state.documentProviderCoarseTarget.range, intent.range)
      ) {
        return applyDocumentPlaceholderAnchorRange(state, intent.returnRange, {
          pageCountMismatchDirection: intent.fromDirection
        })
      }
      return applyDocumentProviderCoarseRange(state, intent.range, {
        enteredByDirection: intent.fromDirection,
        range: intent.range,
        returnRange: intent.returnRange,
        ...(intent.openEnded ? { openEnded: true } : {})
      }, resolvedAnchorBoxes)
  }
}

function createDocumentStructureSelectionOrigin(
  state: EditorState,
  enteredByDirection: DocumentArrowDirection,
  fallbackOriginRange: SourceRange,
  openEnded = false
): DocumentStructureSelectionReturnTarget {
  const originRange = cloneSourceRange(state.selectedSourceRange ?? fallbackOriginRange)
  const originKind =
    state.documentAnchor &&
    isSameSourceRange(state.documentAnchor.selectedSourceRange, originRange)
      ? 'placeholder-anchor'
      : isCollapsedSourceRange(originRange)
        ? 'text-caret'
        : 'source-range'

  return {
    enteredByDirection,
    originKind,
    originRange,
    ...(openEnded ? { openEnded: true } : {})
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

  return applyDocumentTextCaretRange(state, selectedSourceRange)
}

export function applyDocumentStructureSelectionRange(
  state: EditorState,
  selectedSourceRange: SourceRange,
  returnTarget?: DocumentStructureSelectionReturnTarget
): EditorState {
  if (!canDocumentInteractWithSourceRange(state, selectedSourceRange)) {
    return state
  }

  if (
    !returnTarget &&
    hasSameResolvedDocumentStructureSelection(state, selectedSourceRange)
  ) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    documentAnchor: null,
    documentAnchorPageCountRecovery: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: returnTarget
      ? {
          enteredByDirection: returnTarget.enteredByDirection,
          originKind: returnTarget.originKind,
          originRange: cloneSourceRange(returnTarget.originRange),
          ...(returnTarget.openEnded ? { openEnded: true } : {})
        }
      : null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function applyDocumentPointTargetResolution(
  state: EditorState,
  pointRange: SourceRange,
  target: DocumentTarget
): EditorState {
  if (
    !canDocumentInteractWithSourceRange(state, pointRange) ||
    !canDocumentInteractWithSourceRange(state, target.range)
  ) {
    return state
  }

  if (target.kind === 'text') {
    return target.placeholderAnchor
      ? applyDocumentPlaceholderAnchorRange(state, target.range)
      : applyDocumentTextCaretRange(state, target.range)
  }

  if (target.kind === 'visibleStructure') {
    return applyDocumentStructureSelectionRange(state, target.range)
  }

  if (target.kind === 'invisibleSource') {
    return applyDocumentInvisibleSourceRange(state, target.range, {
      enteredByDirection: 'right',
      range: target.range,
      returnRange: pointRange,
      ...(target.openEnded ? { openEnded: true } : {})
    })
  }

  return applyDocumentProviderCoarseRange(state, target.range, {
    enteredByDirection: 'right',
    range: target.range,
    returnRange: pointRange,
    ...(target.openEnded ? { openEnded: true } : {})
  })
}

function applyDocumentInvisibleSourceRange(
  state: EditorState,
  selectedSourceRange: SourceRange,
  target: Omit<DocumentInvisibleSourceTarget, 'anchorBoxes'>,
  resolvedAnchorBoxes?: RenderedSelectionBox[]
): EditorState {
  if (!canDocumentInteractWithSourceRange(state, selectedSourceRange)) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    documentAnchor: null,
    documentAnchorPageCountRecovery: null,
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: {
      enteredByDirection: target.enteredByDirection,
      range: cloneSourceRange(target.range),
      returnRange: cloneSourceRange(target.returnRange),
      anchorBoxes: createDocumentTargetAnchorBoxes(state, resolvedAnchorBoxes),
      ...(target.openEnded ? { openEnded: true } : {})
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
  target: Omit<DocumentProviderCoarseTarget, 'anchorBoxes'>,
  resolvedAnchorBoxes?: RenderedSelectionBox[]
): EditorState {
  if (!canDocumentInteractWithSourceRange(state, selectedSourceRange)) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath:
      selectedSourceRange && state.workspace.files[selectedSourceRange.filePath]
        ? selectedSourceRange.filePath
        : state.activeSourceFilePath,
    documentAnchor: null,
    documentAnchorPageCountRecovery: null,
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: {
      enteredByDirection: target.enteredByDirection,
      range: cloneSourceRange(target.range),
      returnRange: cloneSourceRange(target.returnRange),
      anchorBoxes: createDocumentTargetAnchorBoxes(state, resolvedAnchorBoxes),
      ...(target.openEnded ? { openEnded: true } : {})
    },
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function applyDocumentSelectionMove(
  state: EditorState,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity = 'character'
): EditorState {
  const context = createEditableDocumentSourceContext(state)
  if (!context) {
    return state
  }
  const { filePath, source, selection } = context

  const anchorOffset =
    state.documentSelectionAnchorOffset ??
    (isBackwardDocumentArrowDirection(direction) ? selection.end : selection.start)
  const focusOffset =
    state.documentSelectionFocusOffset ??
    (isBackwardDocumentArrowDirection(direction) ? selection.start : selection.end)
  const nextFocusOffset = createDocumentSelectionMoveFocusOffset(
    source,
    focusOffset,
    direction,
    granularity
  )
  const selectedSourceRange = createSourceRangeForSelection({
    source,
    mainFilePath: filePath,
    selection: {
      start: Math.min(anchorOffset, nextFocusOffset),
      end: Math.max(anchorOffset, nextFocusOffset)
    }
  })

  return {
    ...state,
    documentAnchor: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: anchorOffset,
    documentSelectionFocusOffset: nextFocusOffset,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function createDocumentSelectionMoveTargetRange(
  state: EditorState,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity = 'character'
): SourceRange | null {
  const context = createEditableDocumentSourceContext(state)
  if (!context) {
    return null
  }
  const { filePath, source, selection } = context
  const focusOffset =
    state.documentSelectionFocusOffset ??
    (isBackwardDocumentArrowDirection(direction) ? selection.start : selection.end)
  const nextFocusOffset = createDocumentSelectionMoveFocusOffset(
    source,
    focusOffset,
    direction,
    granularity
  )
  if (nextFocusOffset === focusOffset) {
    return null
  }

  return createCollapsedSourceRange({
    source,
    mainFilePath: filePath,
    offset: nextFocusOffset
  })
}

export function applyResolvedDocumentSelectionMove(
  state: EditorState,
  direction: DocumentArrowDirection,
  target: DocumentTarget | null
): EditorState {
  const context = createEditableDocumentSourceContext(state)
  if (!context || !target) {
    return state
  }
  const { filePath, source, selection } = context
  if (target.range.filePath !== filePath) {
    return state
  }

  const currentAnchorOffset =
    state.documentSelectionAnchorOffset ??
    (isBackwardDocumentArrowDirection(direction) ? selection.end : selection.start)
  const targetStartOffset = Math.min(target.range.start.offset, target.range.end.offset)
  const targetEndOffset = Math.max(target.range.start.offset, target.range.end.offset)
  const anchorIsInsideAtomicTarget =
    target.kind !== 'text' &&
    targetStartOffset <= currentAnchorOffset &&
    currentAnchorOffset <= targetEndOffset
  const anchorOffset = anchorIsInsideAtomicTarget
    ? isBackwardDocumentArrowDirection(direction)
      ? targetEndOffset
      : targetStartOffset
    : currentAnchorOffset
  const nextFocusOffset = isBackwardDocumentArrowDirection(direction)
    ? targetStartOffset
    : targetEndOffset
  const selectedSourceRange = createSourceRangeForSelection({
    source,
    mainFilePath: filePath,
    selection: {
      start: Math.min(anchorOffset, nextFocusOffset),
      end: Math.max(anchorOffset, nextFocusOffset)
    }
  })
  if (!selectedSourceRange) {
    return state
  }

  const canRetainRenderedSelectionBoxes = isSameSourceRange(
    state.selectedSourceRange,
    selectedSourceRange
  )
  const nextState: EditorState = {
    ...state,
    documentAnchor: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    documentSelectionAnchorOffset: anchorOffset,
    documentSelectionFocusOffset: nextFocusOffset,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: canRetainRenderedSelectionBoxes
      ? state.selectedRenderedSelectionBoxes
      : []
  }
  return nextState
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

export function applyDocumentCaretMappingResult(
  state: EditorState,
  result:
    | { kind: 'positions'; positions: EditorState['selectedRenderedPositions'] }
    | { kind: 'target'; target: DocumentTarget | null }
): EditorState {
  if (result.kind === 'positions') {
    return applySelectedRenderedPositions(state, result.positions)
  }

  if (!state.selectedSourceRange || !isCollapsedSourceRange(state.selectedSourceRange)) {
    return state
  }

  if (result.target && result.target.kind !== 'text') {
    if (state.documentAnchorPageCountRecovery) return state
    return applyDocumentPlaceholderAnchorRange(state, state.selectedSourceRange, {
      pageCountMismatchFallbackRange: state.selectedSourceRange
    })
  }

  const intent = createDocumentTargetMoveIntent({
    candidateRange: state.selectedSourceRange,
    direction: 'right',
    target: result.target
  })
  return intent ? applyDocumentTargetMoveIntent(state, intent) ?? state : state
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

  return {
    ...state,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: selectedRenderedSelectionBoxes.map((box) => ({ ...box }))
  }
}

function applyDocumentTextCaretRange(
  state: EditorState,
  selectedSourceRange: SourceRange
): EditorState {
  if (!canDocumentInteractWithSourceRange(state, selectedSourceRange)) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath: selectedSourceRange.filePath,
    documentAnchor: null,
    documentAnchorPageCountRecovery: null,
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

export function applyDocumentPlaceholderAnchorRange(
  state: EditorState,
  selectedSourceRange: SourceRange,
  {
    expectedPageCount,
    pageCountMismatchFallbackRange,
    pageCountMismatchDirection
  }: {
    expectedPageCount?: number
    pageCountMismatchFallbackRange?: SourceRange | null
    pageCountMismatchDirection?: DocumentArrowDirection
  } = {}
): EditorState {
  if (!canDocumentInteractWithSourceRange(state, selectedSourceRange)) {
    return state
  }

  const source = state.workspace.files[selectedSourceRange.filePath]?.contents
  const anchorSource = createDocumentPlaceholderAnchorPreviewSource(
    source ?? '',
    selectedSourceRange
  )
  const inheritedExpectedPageCount =
    expectedPageCount ??
    state.documentAnchor?.expectedPageCount ??
    (
      state.preview.kind === 'typst' &&
      state.preview.snapshot.sourceRevision === state.workspace.sourceRevision &&
      state.preview.svgPages.length > 0
        ? state.preview.svgPages.length
        : undefined
    )
  const inheritedPageCountMismatchFallbackRange =
    pageCountMismatchFallbackRange !== undefined
      ? pageCountMismatchFallbackRange
        ? cloneSourceRange(pageCountMismatchFallbackRange)
        : null
      : state.documentAnchor?.pageCountMismatchFallbackRange !== undefined
        ? state.documentAnchor.pageCountMismatchFallbackRange
          ? cloneSourceRange(state.documentAnchor.pageCountMismatchFallbackRange)
          : null
        : state.selectedSourceRange &&
            !isSameSourceRange(state.selectedSourceRange, selectedSourceRange)
          ? cloneSourceRange(state.selectedSourceRange)
          : null
  const inheritedPageCountMismatchFallbackFeedback =
    resolveDocumentAnchorFallbackFeedback(
      state,
      inheritedPageCountMismatchFallbackRange
    )
  if (
    !state.documentInlineMarkupProjection &&
    state.documentAnchor?.anchorSource === anchorSource &&
    state.documentAnchor.expectedPageCount === inheritedExpectedPageCount &&
    state.documentAnchor.pageCountMismatchDirection === pageCountMismatchDirection &&
    isSameSourceRange(
      state.documentAnchor.pageCountMismatchFallbackRange ?? null,
      inheritedPageCountMismatchFallbackRange
    ) &&
    hasSameDocumentAnchorFallbackFeedback(
      state.documentAnchor.pageCountMismatchFallbackFeedback,
      inheritedPageCountMismatchFallbackFeedback
    ) &&
    isSameSourceRange(state.documentAnchor.selectedSourceRange, selectedSourceRange) &&
    isSameSourceRange(state.selectedSourceRange, selectedSourceRange)
  ) {
    return state
  }

  return {
    ...state,
    documentInlineMarkupProjection: null,
    documentAnchorPageCountRecovery: null,
    documentAnchor: anchorSource
      ? {
          kind: 'document-anchor-preview',
          selectedSourceRange,
          anchorSource,
          ...(inheritedExpectedPageCount === undefined
            ? {}
            : { expectedPageCount: inheritedExpectedPageCount }),
          pageCountMismatchFallbackRange: inheritedPageCountMismatchFallbackRange,
          pageCountMismatchFallbackFeedback:
            inheritedPageCountMismatchFallbackFeedback,
          ...(pageCountMismatchDirection
            ? { pageCountMismatchDirection }
            : {})
        }
      : null,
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
