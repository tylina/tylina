import type {
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'
import { isDocumentAnchorPreviewPatch } from '../pending-source-patch'
import { isSameSourceRange } from '../source-range'
import type { EditorState } from '../types'
import {
  createEditorCompileRequestKey,
  createEditorCompileWorkspace
} from './compile'

export function createDocumentTargetMoveWorkspace(state: EditorState): WorkspaceState {
  return isDocumentAnchorPreviewPatch(state.pendingSourcePatch)
    ? createCanonicalDocumentTargetWorkspace(state)
    : createEditorCompileWorkspace(state)
}

export function canApplyDocumentTargetMoveResolution(
  currentState: EditorState,
  {
    requestKey,
    workspace,
    previousRange
  }: {
    requestKey: string
    workspace: WorkspaceState
    previousRange: SourceRange | null
  }
): boolean {
  const currentWorkspace = createDocumentTargetMoveWorkspace(currentState)
  const hasResolvableDocumentSurface =
    currentState.compileStatus === 'success' ||
    isDocumentAnchorPreviewPatch(currentState.pendingSourcePatch)

  return (
    createEditorCompileRequestKey(currentState) === requestKey &&
    currentWorkspace.renderGeneration === workspace.renderGeneration &&
    currentWorkspace.sourceRevision === workspace.sourceRevision &&
    hasResolvableDocumentSurface &&
    currentState.preview.kind === 'typst' &&
    (!previousRange || isSameSourceRange(currentState.selectedSourceRange, previousRange))
  )
}

function createCanonicalDocumentTargetWorkspace(state: EditorState): WorkspaceState {
  const mainFile = state.workspace.files[state.workspace.mainFilePath]
  if (mainFile?.contents === state.source) {
    return state.workspace
  }

  return {
    ...state.workspace,
    files: {
      ...state.workspace.files,
      [state.workspace.mainFilePath]: {
        path: state.workspace.mainFilePath,
        contents: state.source
      }
    },
    sourceRevision: state.workspace.sourceRevision + 1
  }
}
