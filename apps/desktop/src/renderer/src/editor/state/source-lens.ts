import {
  applySourcePatchTransaction,
  type SourceRange
} from '@tylina/document-intelligence'
import { isSourceLensPreviewPatch } from '../pending-source-patch'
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
    range,
    replacement
  }: {
    range: SourceRange
    replacement: string
  }
): EditorState {
  const activePatch =
    isSourceLensPreviewPatch(state.pendingSourcePatch) &&
    isSameSourceRange(state.pendingSourcePatch.sourceRange, range)
      ? state.pendingSourcePatch
      : null
  const filePath = activePatch?.filePath ?? range.filePath
  const originalSource =
    activePatch?.originalSource ??
    state.workspace.files[filePath]?.contents ??
    (filePath === state.workspace.mainFilePath ? state.source : null)
  if (originalSource === null) {
    return state
  }

  const selection = createSourceSelectionForRange({
    source: originalSource,
    mainFilePath: filePath,
    selectedSourceRange: range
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
  const pendingSourcePatch: SourceLensPreviewPatch = activePatch
    ? {
        ...activePatch,
        draftSource: nextSource,
        selectedSourceRange
      }
    : {
        kind: 'source-lens-preview',
        filePath,
        originalSource,
        draftSource: nextSource,
        sourceRange: range,
        selectedSourceRange,
        originalPreview: state.preview,
        originalRenderGeneration: state.workspace.renderGeneration,
        originalCompileStatus: state.compileStatus,
        originalSelectedRenderedPositions: state.selectedRenderedPositions.map((position) => ({
          ...position
        })),
        originalSelectedRenderedSelectionBoxes: state.selectedRenderedSelectionBoxes.map(
          (box) => ({ ...box })
        )
      }

  return {
    ...state,
    source: state.source,
    pendingSourcePatch,
    compileStatus: 'compiling',
    compileError: null,
    selectedSourceRange: range,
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
  if (!isSourceLensPreviewPatch(state.pendingSourcePatch)) {
    return state
  }

  const patch = state.pendingSourcePatch

  return {
    ...state,
    source:
      patch.filePath === state.workspace.mainFilePath ? patch.originalSource : state.source,
    workspace: {
      ...state.workspace,
      renderGeneration: patch.originalRenderGeneration
    },
    pendingSourcePatch: null,
    compileStatus: patch.originalCompileStatus,
    compileError: null,
    selectedSourceRange: patch.sourceRange,
    selectionLadderStack: [],
    selectedRenderedPositions: patch.originalSelectedRenderedPositions.map((position) => ({
      ...position
    })),
    selectedRenderedSelectionBoxes: patch.originalSelectedRenderedSelectionBoxes.map((box) => ({
      ...box
    })),
    preview: patch.originalPreview
  }
}

export function commitSourceLensPreviewDraft(state: EditorState): EditorState {
  if (!isSourceLensPreviewPatch(state.pendingSourcePatch)) {
    return state
  }

  const patch = state.pendingSourcePatch
  if (patch.draftSource === patch.originalSource) {
    return cancelSourceLensPreviewDraft(state)
  }

  const draftSourceRevision = state.workspace.sourceRevision + 1
  if (
    state.compileStatus !== 'success' ||
    state.preview.snapshot.sourceRevision !== draftSourceRevision
  ) {
    return state
  }

  const committedSource =
    state.workspace.files[patch.filePath]?.contents ?? patch.originalSource
  if (committedSource !== patch.originalSource) {
    return state
  }

  const { workspace, history } = applySourcePatchTransaction({
    workspace: state.workspace,
    history: state.history,
    patch: {
      path: patch.filePath,
      before: patch.originalSource,
      after: patch.draftSource
    },
    viewState: {
      mode: state.mode,
      selectedSourceRange: patch.selectedSourceRange
    }
  })

  return {
    ...state,
    source:
      patch.filePath === state.workspace.mainFilePath
        ? patch.draftSource
        : workspace.files[workspace.mainFilePath]?.contents ?? state.source,
    workspace,
    history,
    pendingSourcePatch: null,
    compileError: null,
    selectedSourceRange: patch.selectedSourceRange,
    documentStructureSelectionReturnTarget: null,
    documentInvisibleSourceTarget: null,
    documentProviderCoarseTarget: null,
    selectionLadderStack: [],
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}
