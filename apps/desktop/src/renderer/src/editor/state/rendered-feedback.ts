import type { SourceRange } from '@tylina/document-intelligence'
import type { RenderedPosition } from '../../../../shared/document-intelligence'
import {
  isDocumentAnchorPreviewPatch,
  isDocumentCompositionPreviewPatch
} from '../pending-source-patch'
import { isCollapsedSourceRange } from '../source-range'
import type { EditorState, PendingSourcePatch } from '../types'
import { createEditorCompileWorkspace } from './compile'
import { markDocumentAnchorPreviewCompileFailed } from './status'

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

export function shouldRenderDocumentSourceSelectionRange(
  range: SourceRange,
  source: string
): boolean {
  if (isCollapsedSourceRange(range)) {
    return false
  }

  return !isInvisibleWhitespaceRange(range, source)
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

function isInvisibleWhitespaceRange(range: SourceRange, source: string): boolean {
  const start = Math.min(range.start.offset, range.end.offset)
  const end = Math.max(range.start.offset, range.end.offset)
  return start < end && source.slice(start, end).trim().length === 0
}

function canResolveRenderedMappingForPendingSourcePatch(
  pendingSourcePatch: PendingSourcePatch | null
): boolean {
  return (
    !pendingSourcePatch ||
    isDocumentCompositionPreviewPatch(pendingSourcePatch) ||
    isDocumentAnchorPreviewPatch(pendingSourcePatch)
  )
}
