import { createCollapsedSourceRange } from '../source-text'
import type {
  CompileStatus,
  DocumentAnchorPreviewPatch,
  DocumentCompositionPreviewPatch,
  EditorState
} from '../types'
import { readWorkspaceMainSource } from '../workspace-source'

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
  if (state.externalEditTransition) {
    return {
      ...state,
      compileStatus: state.externalEditTransition.originalCompileStatus,
      compileError: null
    }
  }

  if (state.documentComposition) {
    return markDocumentCompositionPreviewCompileFailed(state, state.documentComposition)
  }

  if (state.documentInlineMarkupProjection) {
    return markDocumentInlineMarkupProjectionFailed(state)
  }

  if (state.documentAnchor) {
    return markDocumentAnchorPreviewCompileFailed(
      state,
      state.documentAnchor,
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

/** Stop presentation work while retaining canonical input and the last successful frame. */
export function markEditorCompileCancelled(state: EditorState): EditorState {
  const settled = markEditorCompileFailed(state, '')
  return { ...settled, compileError: null,
    compileStatus: settled.preview.kind === 'loading' ? 'first-render-failed' : 'idle' }
}

export function markEditorPreviewRenderFailed(
  state: EditorState,
  renderError: string
): EditorState {
  if (state.documentInlineMarkupProjection) {
    return markDocumentInlineMarkupProjectionFailed(state)
  }
  const compileStatus: CompileStatus =
    state.preview.kind === 'loading' ? 'first-render-failed' : 'failed'
  if (state.compileStatus === compileStatus && state.compileError === renderError) {
    return state
  }

  return { ...state, compileStatus, compileError: renderError }
}

function markDocumentInlineMarkupProjectionFailed(
  state: EditorState
): EditorState {
  return {
    ...state,
    documentInlineMarkupProjection: null,
    compileStatus: state.preview.kind === 'loading'
      ? 'first-render-pending'
      : 'success',
    compileError: null
  }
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
  const committedSource = readWorkspaceMainSource(state.workspace)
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
    state.documentAnchor === null &&
    state.compileStatus === 'failed' &&
    state.compileError === resolvedCompileError
  ) {
    return state
  }

  return {
    ...state,
    documentAnchor: null,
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
