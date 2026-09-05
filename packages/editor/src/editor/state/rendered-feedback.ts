import type { SourceRange } from '@tylina/document-intelligence'
import type { RenderedPosition } from '@tylina/editor-host/document-intelligence'
import { isCollapsedSourceRange } from '../source-range'
import type { EditorState } from '../types'
import { createEditorCompileWorkspace } from './compile'
import { markDocumentAnchorPreviewCompileFailed } from './status'

export function applySelectedRenderedPositions(
  state: EditorState,
  selectedRenderedPositions: RenderedPosition[]
): EditorState {
  if (
    selectedRenderedPositions.length === 0 &&
    state.documentAnchor
  ) {
    return markDocumentAnchorPreviewCompileFailed(
      state,
      state.documentAnchor,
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

export function canResolveSelectedRenderedCaret(
  state: EditorState
): state is EditorState & { selectedSourceRange: SourceRange } {
  const mappingWorkspace = createEditorCompileWorkspace(state)
  return (
    isDocumentSurfaceActive(state) &&
    state.sourceLensPreview === null &&
    state.documentNodeDragPreview === null &&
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
    isDocumentSurfaceActive(state) &&
    state.sourceLensPreview === null &&
    state.documentNodeDragPreview === null &&
    state.compileStatus === 'success' &&
    state.preview.kind === 'typst' &&
    state.preview.snapshot.sourceRevision === mappingWorkspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === mappingWorkspace.renderGeneration &&
    state.selectedSourceRange !== null &&
    !isCollapsedSourceRange(state.selectedSourceRange)
  )
}

export const canResolveSelectedRenderedPositions = canResolveSelectedRenderedCaret

function isDocumentSurfaceActive(state: EditorState): boolean {
  return (
    (state.mode === 'document' || state.mode === 'split') &&
    state.activeEditingSurface === 'document'
  )
}
