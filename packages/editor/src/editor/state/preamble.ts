import type { SourceRange } from '@tylina/document-intelligence'

import type { EditorState, PreamblePreviewPatch } from '../types'
import { createSourceSelectionForRange } from '../source-pane'
import { applySelectedSourceRange } from './source-selection'

/** Cursor events belong to the current draft, whose offsets can exceed canonical EOF. */
export function applyPreambleSelection(
  state: EditorState,
  sessionId: number,
  selectedSourceRange: SourceRange
): EditorState {
  const draft = state.preamblePreview
  if (!draft) return applySelectedSourceRange(state, selectedSourceRange)
  if (draft.sessionId !== sessionId) return state
  const selection = createSourceSelectionForRange({
    source: draft.draftSource,
    mainFilePath: draft.filePath,
    selectedSourceRange
  })
  if (!selection || selection.end > draft.sourceRange.end.offset) return state
  if (sameSourceRange(state.selectedSourceRange, selectedSourceRange) &&
      sameSourceRange(draft.selectedSourceRange, selectedSourceRange)) return state
  return {
    ...state,
    selectedSourceRange,
    preamblePreview: { ...draft, selectedSourceRange }
  }
}

export function applyPreamblePreviewDraft(
  state: EditorState,
  {
    sessionId,
    sourceRange,
    draftSource,
    selectedSourceRange
  }: {
    sessionId: number
    sourceRange: SourceRange
    draftSource: string
    selectedSourceRange: SourceRange | null
  }
): EditorState {
  const activePatch = state.preamblePreview?.sessionId === sessionId
    ? state.preamblePreview
    : null
  const originalSource = activePatch?.originalSource ??
    state.workspace.files[sourceRange.filePath]?.contents
  if (originalSource === undefined) return state

  if (draftSource === originalSource) {
    return {
      ...state,
      preamblePreview: null,
      compileStatus: activePatch
        ? state.preview.kind === 'loading' ? 'first-render-pending' : 'compiling'
        : state.compileStatus,
      compileError: activePatch ? null : state.compileError,
      selectedSourceRange
    }
  }

  const patch: PreamblePreviewPatch = activePatch
    ? {
        ...activePatch,
        draftRevision: activePatch.draftRevision + 1,
        draftSource,
        sourceRange,
        selectedSourceRange
      }
    : {
        kind: 'preamble-preview',
        sessionId,
        draftRevision: 1,
        filePath: sourceRange.filePath,
        originalSource,
        draftSource,
        sourceRange,
        selectedSourceRange
      }

  if (activePatch?.draftSource === draftSource &&
      sameSourceRange(activePatch.selectedSourceRange, selectedSourceRange)) {
    return state
  }

  return {
    ...state,
    preamblePreview: patch,
    sourceLensPreview: null,
    sourceComposition: null,
    documentNodeDragPreview: null,
    documentComposition: null,
    documentInlineMarkupProjection: null,
    documentAnchor: null,
    externalEditTransition: null,
    compileStatus: 'compiling',
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: []
  }
}

function sameSourceRange(
  left: SourceRange | null,
  right: SourceRange | null
): boolean {
  if (!left || !right) return left === right
  return left.filePath === right.filePath &&
    left.start.offset === right.start.offset &&
    left.end.offset === right.end.offset
}

export function cancelPreamblePreviewDraft(state: EditorState): EditorState {
  if (!state.preamblePreview) return state
  return {
    ...state,
    preamblePreview: null,
    compileStatus: state.preview.kind === 'loading'
      ? 'first-render-pending'
      : 'compiling',
    compileError: null
  }
}
