import {
  applySourcePatchTransaction,
  type HistoryState,
  type SourceRange,
  type WorkspaceState
} from '@tylina/document-intelligence'
import {
  createLoadingPreview,
  createScaffoldPreview
} from '../preview-state'
import type { EditorState, PendingSourcePatch } from '../types'

export function applyEditorSourcePatch(
  state: EditorState,
  {
    source,
    selectedSourceRange,
    pendingSourcePatch
  }: {
    source: string
    selectedSourceRange: SourceRange | null
    pendingSourcePatch?: PendingSourcePatch | null
  }
): EditorState {
  if (pendingSourcePatch) {
    return {
      ...state,
      source,
      pendingSourcePatch,
      compileError: null,
      selectedSourceRange,
      selectionLadderStack: [],
      documentSelectionAnchorOffset: null,
      documentSelectionFocusOffset: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    }
  }

  const { workspace, history } = applySourcePatchTransaction({
    workspace: state.workspace,
    history: state.history,
    patch: {
      path: state.workspace.mainFilePath,
      before: state.source,
      after: source
    },
    viewState: {
      mode: state.mode,
      selectedSourceRange
    }
  })

  return applyEditorSourceResult(state, {
    source,
    workspace,
    history,
    selectedSourceRange
  })
}

export function applyEditorSourceResult(
  state: EditorState,
  {
    source,
    workspace,
    history,
    selectedSourceRange
  }: {
    source: string
    workspace: WorkspaceState
    history: HistoryState
    selectedSourceRange: SourceRange | null
  }
): EditorState {
  if (state.preview.kind === 'typst') {
    return {
      ...state,
      source,
      workspace,
      history,
      pendingSourcePatch: null,
      compileError: null,
      selectedSourceRange,
      selectionLadderStack: [],
      documentSelectionAnchorOffset: null,
      documentSelectionFocusOffset: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    }
  }

  if (state.preview.kind === 'loading') {
    return {
      ...state,
      source,
      workspace,
      history,
      pendingSourcePatch: null,
      compileStatus: 'first-render-pending',
      compileError: null,
      selectedSourceRange,
      selectionLadderStack: [],
      documentSelectionAnchorOffset: null,
      documentSelectionFocusOffset: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: [],
      preview: createLoadingPreview(workspace)
    }
  }

  const rendered = createScaffoldPreview(workspace, source)

  return {
    ...state,
    source,
    workspace: rendered.workspace,
    history,
    pendingSourcePatch: null,
    compileStatus: 'scaffold',
    compileError: null,
    selectedSourceRange,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: [],
    preview: rendered.preview
  }
}

export function replacePendingSourceDraft(state: EditorState, source: string): EditorState {
  const committedSource =
    state.workspace.files[state.workspace.mainFilePath]?.contents ?? state.source

  return {
    ...state,
    source,
    pendingSourcePatch:
      source === committedSource
        ? null
        : {
            selectedSourceRange: null
          },
    selectedSourceRange: null,
    selectionLadderStack: [],
    documentSelectionAnchorOffset: null,
    documentSelectionFocusOffset: null,
    selectedRenderedPositions: [],
    selectedRenderedSelectionBoxes: []
  }
}
