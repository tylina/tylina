import type { SourceRange } from '@tylina/document-intelligence'

import type { EditorState } from '../types'

export function applyDocumentNodeDragPreview(
  state: EditorState,
  {
    sessionId,
    filePath,
    sourceRevision,
    draftSource,
    selectedSourceRange
  }: {
    sessionId: number
    filePath: string
    sourceRevision: number
    draftSource: string
    selectedSourceRange: SourceRange
  }
): EditorState {
  if (state.workspace.sourceRevision !== sourceRevision) return state
  const originalSource = state.workspace.files[filePath]?.contents
  if (originalSource === undefined || draftSource === originalSource) return state

  const activePatch =
    state.documentNodeDragPreview?.sessionId === sessionId &&
    state.documentNodeDragPreview.filePath === filePath &&
    state.documentNodeDragPreview.sourceRevision === sourceRevision &&
    state.documentNodeDragPreview.originalSource === originalSource
      ? state.documentNodeDragPreview
      : null
  if (activePatch?.draftSource === draftSource) return state

  return {
    ...state,
    sourceLensPreview: null,
    sourceComposition: null,
    documentNodeDragPreview: activePatch
      ? {
          ...activePatch,
          draftRevision: activePatch.draftRevision + 1,
          draftSource,
          selectedSourceRange
        }
      : {
          kind: 'document-node-drag-preview',
          sessionId,
          draftRevision: 1,
          sourceRevision,
          filePath,
          originalSource,
          draftSource,
          selectedSourceRange
    },
    documentComposition: null,
    documentInlineMarkupProjection: null,
    documentAnchor: null,
    compileStatus: 'compiling',
    compileError: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}

export function cancelDocumentNodeDragPreview(
  state: EditorState,
  sessionId?: number
): EditorState {
  if (
    !state.documentNodeDragPreview ||
    (sessionId !== undefined && state.documentNodeDragPreview.sessionId !== sessionId)
  ) return state

  return {
    ...state,
    documentNodeDragPreview: null,
    compileStatus: state.preview.kind === 'loading'
      ? 'first-render-pending'
      : 'compiling',
    compileError: null
  }
}
