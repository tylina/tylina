import {
  applySourcePatchTransaction,
  type WorkspaceState
} from '@tylina/document-intelligence'
import type { EditorState } from '../types'
import {
  applyEditorSourcePatch,
  applyEditorSourceResult,
  replacePendingSourceDraft
} from './source-result'

export function updateEditorSource(state: EditorState, source: string): EditorState {
  if (source === state.source) {
    return state
  }

  if (state.pendingSourcePatch) {
    return replacePendingSourceDraft(state, source)
  }

  return applyEditorSourcePatch(state, {
    source,
    selectedSourceRange: null
  })
}

export function updateEditorSourceFile(
  state: EditorState,
  filePath: string,
  source: string
): EditorState {
  if (filePath === state.workspace.mainFilePath) {
    return {
      ...updateEditorSource(state, source),
      activeSourceFilePath: filePath
    }
  }

  const currentSource = state.workspace.files[filePath]?.contents
  if (currentSource === undefined || currentSource === source) {
    return state
  }

  if (state.pendingSourcePatch) {
    return state
  }

  const { workspace, history } = applySourcePatchTransaction({
    workspace: state.workspace,
    history: state.history,
    patch: {
      path: filePath,
      before: currentSource,
      after: source
    },
    viewState: {
      mode: state.mode,
      selectedSourceRange: null
    }
  })

  return {
    ...applyEditorSourceResult(state, {
      source: workspace.files[workspace.mainFilePath]?.contents ?? state.source,
      workspace,
      history,
      selectedSourceRange: null
    }),
    activeEditingSurface: 'source',
    activeSourceFilePath: filePath
  }
}

export function switchEditorWorkspaceMainFile(
  state: EditorState,
  filePath: string
): EditorState {
  const file = state.workspace.files[filePath]
  if (!file || !filePath.endsWith('.typ') || filePath === state.workspace.mainFilePath) {
    return state
  }

  if (state.pendingSourcePatch) {
    return state
  }

  const workspace: WorkspaceState = {
    ...state.workspace,
    mainFilePath: filePath
  }

  return {
    ...applyEditorSourceResult(state, {
      source: file.contents,
      workspace,
      history: state.history,
      selectedSourceRange: null
    }),
    activeSourceFilePath: filePath
  }
}

export function openEditorSourceFile(state: EditorState, filePath: string): EditorState {
  const file = state.workspace.files[filePath]
  if (!file || !filePath.endsWith('.typ') || state.pendingSourcePatch) {
    return state
  }

  return {
    ...state,
    mode: state.mode === 'document' ? 'split' : state.mode,
    activeEditingSurface: 'source',
    activeSourceFilePath: filePath,
    selectedSourceRange: null,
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
