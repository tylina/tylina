import type {
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'
import { isSameSourceRange } from '../source-range'
import type { EditorState } from '../types'
import {
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createWorkspaceProviderInput
} from './compile'

export function createDocumentTargetMoveWorkspace(state: EditorState): WorkspaceState {
  return state.documentAnchor || state.documentInlineMarkupProjection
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
  const compileWorkspace = createEditorCompileWorkspace(currentState)

  // The same compile input may finish a render while its target request is pending.
  // Source revision and request key, not render generation, own semantic validity.
  return (
    createEditorCompileRequestKey(currentState) === requestKey &&
    (
      currentWorkspace.sourceRevision === workspace.sourceRevision ||
      compileWorkspace.sourceRevision === workspace.sourceRevision
    ) &&
    currentState.preview.kind === 'typst' &&
    (!previousRange || isSameSourceRange(currentState.selectedSourceRange, previousRange))
  )
}

export function canApplyDocumentEditTargetResolution(
  currentState: EditorState,
  {
    requestKey,
    workspace,
    previousRange
  }: {
    requestKey: string
    workspace: WorkspaceState
    previousRange: SourceRange
  }
): boolean {
  const currentWorkspace = createDocumentTargetMoveWorkspace(currentState)
  const compileWorkspace = createEditorCompileWorkspace(currentState)

  // Exact edit targets are source-backed; the same source can finish rendering
  // while its provider request is still pending.
  return (
    createEditorCompileRequestKey(currentState) === requestKey &&
    (
      currentWorkspace.sourceRevision === workspace.sourceRevision ||
      compileWorkspace.sourceRevision === workspace.sourceRevision
    ) &&
    currentState.preview.kind === 'typst' &&
    isSameSourceRange(currentState.selectedSourceRange, previousRange)
  )
}

function createCanonicalDocumentTargetWorkspace(state: EditorState): WorkspaceState {
  return createWorkspaceProviderInput(state.workspace)
}
