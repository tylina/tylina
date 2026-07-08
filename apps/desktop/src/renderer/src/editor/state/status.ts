import { createCollapsedSourceRange } from '../source-text'
import {
  isDocumentAnchorPreviewPatch,
  isDocumentCompositionPreviewPatch
} from '../pending-source-patch'
import type {
  CompileStatus,
  DocumentAnchorPreviewPatch,
  DocumentCompositionPreviewPatch,
  EditorState
} from '../types'

const DOCUMENT_ANCHOR_PLACEHOLDER_FAILURE =
  'DocumentTarget placeholder anchor failed: resolver must identify a text span, visible structure selection, or invisible source target before using a placeholder.'

export function markEditorCompiling(state: EditorState): EditorState {
  if (state.preview.kind === 'loading') {
    if (state.compileStatus === 'first-render-pending' && state.compileError === null) {
      return state
    }

    return { ...state, compileStatus: 'first-render-pending', compileError: null }
  }

  if (state.compileStatus === 'compiling' && state.compileError === null) {
    return state
  }

  return { ...state, compileStatus: 'compiling', compileError: null }
}

export function markEditorCompileFailed(state: EditorState, compileError: string): EditorState {
  if (isDocumentCompositionPreviewPatch(state.pendingSourcePatch)) {
    return markDocumentCompositionPreviewCompileFailed(state, state.pendingSourcePatch)
  }

  if (isDocumentAnchorPreviewPatch(state.pendingSourcePatch)) {
    return markDocumentAnchorPreviewCompileFailed(
      state,
      state.pendingSourcePatch,
      compileError
    )
  }

  const compileStatus: CompileStatus =
    state.preview.kind === 'loading' ? 'first-render-failed' : 'failed'

  if (state.compileStatus === compileStatus && state.compileError === compileError) {
    return state
  }

  return { ...state, compileStatus, compileError }
}

function markDocumentCompositionPreviewCompileFailed(
  state: EditorState,
  patch: DocumentCompositionPreviewPatch
): EditorState {
  if (state.compileStatus !== 'compiling' && state.compileError === null) {
    return state
  }

  return {
    ...state,
    compileStatus: patch.originalCompileStatus,
    compileError: null
  }
}

export function markDocumentAnchorPreviewCompileFailed(
  state: EditorState,
  patch: DocumentAnchorPreviewPatch,
  compileError: string
): EditorState {
  const committedSource =
    state.workspace.files[state.workspace.mainFilePath]?.contents ?? state.source
  const selectedOffset = Math.max(
    0,
    Math.min(patch.selectedSourceRange.start.offset, committedSource.length)
  )
  const selectedSourceRange = createCollapsedSourceRange({
    source: committedSource,
    mainFilePath: state.workspace.mainFilePath,
    offset: selectedOffset
  })
  const resolvedCompileError = `${DOCUMENT_ANCHOR_PLACEHOLDER_FAILURE} ${compileError}`

  if (
    state.pendingSourcePatch === null &&
    state.source === committedSource &&
    state.compileStatus === 'failed' &&
    state.compileError === resolvedCompileError
  ) {
    return state
  }

  return {
    ...state,
    source: committedSource,
    pendingSourcePatch: null,
    compileStatus: 'failed',
    compileError: resolvedCompileError,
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
