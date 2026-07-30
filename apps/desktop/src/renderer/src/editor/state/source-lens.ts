import type { SourceRange } from '@tylina/document-intelligence'
import { createSourceSelectionForRange } from '../source-pane'
import { createCollapsedSourceRange } from '../source-text'
import { isSameSourceRange } from '../source-range'
import type {
  EditorState,
  SourceLensPreviewPatch
} from '../types'

export function applySourceLensPreviewDraft(
  state: EditorState,
  {
    sessionId,
    range,
    editRange = range,
    replacement,
    retainedSelectionRange
  }: {
    sessionId: number
    range: SourceRange
    editRange?: SourceRange
    replacement: string
    retainedSelectionRange?: SourceRange
  }
): EditorState {
  const activePatch =
    state.sourceLensPreview &&
    state.sourceLensPreview.sessionId === sessionId &&
    isSameSourceRange(state.sourceLensPreview.sourceRange, range)
      ? state.sourceLensPreview
      : null
  const filePath = activePatch?.filePath ?? range.filePath
  const originalSource =
    activePatch?.originalSource ??
    state.workspace.files[filePath]?.contents ??
    null
  if (originalSource === null) {
    return state
  }

  const selection = createSourceSelectionForRange({
    source: originalSource,
    mainFilePath: filePath,
    selectedSourceRange: editRange
  })

  if (!selection) {
    return state
  }

  const nextSource =
    originalSource.slice(0, selection.start) +
    replacement +
    originalSource.slice(selection.end)
  if (activePatch && nextSource === activePatch.draftSource) {
    return state
  }
  if (!activePatch && nextSource === originalSource) {
    return state
  }

  const selectedSourceRange = createCollapsedSourceRange({
    source: nextSource,
    mainFilePath: filePath,
    offset: selection.start + replacement.length
  })
  const sourceLensPreview: SourceLensPreviewPatch = activePatch
    ? {
        ...activePatch,
        draftRevision: activePatch.draftRevision + 1,
        draftSource: nextSource,
        editRange,
        selectedSourceRange
      }
    : {
        kind: 'source-lens-preview',
        sessionId,
        draftRevision: 1,
        filePath,
        originalSource,
        draftSource: nextSource,
        sourceRange: range,
        editRange,
        selectedSourceRange,
        originalSelectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
          ...position
        })),
        originalSelectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map(
          (box) => ({ ...box })
        )
      }

  return {
    ...state,
    sourceLensPreview,
    sourceComposition: null,
    documentNodeDragPreview: null,
    documentComposition: null,
    documentInlineMarkupProjection: null,
    documentAnchor: null,
    compileStatus: 'compiling',
    compileError: null,
    selectedSourceRange: retainedSelectionRange ?? range,
    selectionLadderStack: [],
    selectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
      ...position
    })),
    selectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map((box) => ({
      ...box
    }))
  }
}

export function cancelSourceLensPreviewDraft(state: EditorState): EditorState {
  if (!state.sourceLensPreview) {
    return state
  }

  const patch = state.sourceLensPreview

  return {
    ...state,
    sourceLensPreview: null,
    compileStatus: state.preview.kind === 'loading'
      ? 'first-render-pending'
      : 'compiling',
    compileError: null,
    selectedSourceRange: patch.sourceRange,
    selectionLadderStack: [],
    selectedRenderedPositions: patch.originalSelectedRenderedPositions.map((position) => ({
      ...position
    })),
    selectedRenderedSelectionBoxes: patch.originalSelectedRenderedSelectionBoxes.map((box) => ({
      ...box
    }))
  }
}
