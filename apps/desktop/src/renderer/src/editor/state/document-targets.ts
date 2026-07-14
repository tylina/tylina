import {
  type DocumentTarget,
  type DocumentTargetContext,
  type SourceRange
} from '@tylina/document-intelligence'
import {
  createCollapsedSourceRange,
  nextDocumentWordBoundaryOffset,
  nextSourceOffset,
  previousDocumentWordBoundaryOffset,
  previousSourceOffset,
  sourceOffsetOnAdjacentLine
} from '../source-text'
import type { RenderedSelectionBox } from '../rendered-overlay'
import {
  createSourceRangeForSelection,
  type SourceSelection
} from '../source-pane'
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
import { createDocumentTargetBoundaryMoveRange } from './document-target-boundaries'
import { canDocumentInteractWithSourceRange } from './document-interaction-scope'

export function createDocumentCaretMoveTargetRange(
  state: EditorState,
  direction: DocumentArrowDirection,
  granularity: DocumentMoveGranularity = 'character'
): SourceRange | null {
  const sourceTarget =
    state.documentInvisibleSourceTarget ?? state.documentProviderCoarseTarget
  if (sourceTarget && isDocumentEditingSurfaceActive(state)) {
    return createDocumentTargetBoundaryMoveRange(
      state,
      sourceTarget.range,
      direction
    )
  }

  const structureTarget = state.documentStructureSelectionReturnTarget
  if (
    structureTarget?.openEnded &&
    structureTarget.enteredByDirection === direction &&
    state.selectedSourceRange &&
    !isCollapsedSourceRange(state.selectedSourceRange) &&
    isDocumentEditingSurfaceActive(state)
  ) {
    return createDocumentTargetBoundaryMoveRange(
      state,
      state.selectedSourceRange,
      direction
    )
  }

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

export function applyDocumentDeletionBoundaryAnchor(
  state: EditorState,
  direction: DocumentDeletionDirection
): EditorState | null {
  const context = createEditableDocumentSourceContext(state)
  const selection = context?.selection
  if (!context || !selection || selection.start !== selection.end) {
    return null
  }

  const isAtSourceBoundary =
    direction === 'backspace'
      ? selection.start === 0
      : selection.end === context.source.length
  if (!isAtSourceBoundary) {
    return null
  }

  return applyDocumentPlaceholderAnchorRange(
    state,
    createCollapsedSourceRange({
      source: context.source,
      mainFilePath: context.filePath,
      offset: selection.start
    })
  )
}

export function applyDocumentDeletionTargetResolution(
  state: EditorState,
  direction: DocumentDeletionDirection,
  target: DocumentTarget | null,
  granularity: DocumentDeletionGranularity = 'character'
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
    })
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
        return applyDocumentPlaceholderAnchorRange(state, intent.returnRange)
      }
      return applyDocumentInvisibleSourceRange(state, intent.range, {
        enteredByDirection: intent.fromDirection,
        range: intent.range,
        returnRange: intent.returnRange,
        ...(intent.openEnded ? { openEnded: true } : {})
      })
    case 'provider-coarse':
      if (
        state.documentProviderCoarseTarget &&
        isSameSourceRange(state.documentProviderCoarseTarget.range, intent.range)
      ) {
        return applyDocumentPlaceholderAnchorRange(state, intent.returnRange)
      }
      return applyDocumentProviderCoarseRange(state, intent.range, {
        enteredByDirection: intent.fromDirection,
        range: intent.range,
        returnRange: intent.returnRange,
        ...(intent.openEnded ? { openEnded: true } : {})
      })
  }
}

export function hasActiveDocumentFeedback(state: EditorState): boolean {
  return (
    state.selectedRenderedPositions.length > 0 ||
    state.selectedRenderedSelectionBoxes.length > 0 ||
    state.documentInvisibleSourceTarget !== null ||
    state.documentProviderCoarseTarget !== null ||
    state.documentAnchor !== null
  )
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

  return applyDocumentTargetCaretRange(state, selectedSourceRange)
}

export function applyDocumentStructureSelectionRange(
  state: EditorState,
  selectedSourceRange: SourceRange,
  returnTarget?: DocumentStructureSelectionReturnTarget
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
  target: DocumentTarget | null
): EditorState {
  if (
    !canDocumentInteractWithSourceRange(state, pointRange) ||
    (target && !canDocumentInteractWithSourceRange(state, target.range))
  ) {
    return state
  }

  if (!target || target.kind === 'text') {
    return applyDocumentTextCaretRange(state, target?.range ?? pointRange)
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
  target: Omit<DocumentInvisibleSourceTarget, 'anchorBoxes'>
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
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: {
      enteredByDirection: target.enteredByDirection,
      range: cloneSourceRange(target.range),
      returnRange: cloneSourceRange(target.returnRange),
      anchorBoxes: createDocumentTargetAnchorBoxes(state),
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
  target: Omit<DocumentProviderCoarseTarget, 'anchorBoxes'>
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
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: {
      enteredByDirection: target.enteredByDirection,
      range: cloneSourceRange(target.range),
      returnRange: cloneSourceRange(target.returnRange),
      anchorBoxes: createDocumentTargetAnchorBoxes(state),
      ...(target.openEnded ? { openEnded: true } : {})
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

  return {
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
    mainFilePath: state.selectedSourceRange.filePath,
    offset
  })
}

function applyDocumentTargetCaretRange(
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
  if (!canDocumentInteractWithSourceRange(state, selectedSourceRange)) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath: selectedSourceRange.filePath,
    documentAnchor: null,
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
  selectedSourceRange: SourceRange
): EditorState {
  if (!canDocumentInteractWithSourceRange(state, selectedSourceRange)) {
    return state
  }

  const source = state.workspace.files[selectedSourceRange.filePath]?.contents
  const anchorSource = createDocumentPlaceholderAnchorPreviewSource(
    source ?? '',
    selectedSourceRange
  )
  if (
    state.documentAnchor?.anchorSource === anchorSource &&
    isSameSourceRange(state.documentAnchor.selectedSourceRange, selectedSourceRange) &&
    isSameSourceRange(state.selectedSourceRange, selectedSourceRange)
  ) {
    return state
  }

  return {
    ...state,
    documentAnchor: anchorSource
      ? {
          kind: 'document-anchor-preview',
          selectedSourceRange,
          anchorSource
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
