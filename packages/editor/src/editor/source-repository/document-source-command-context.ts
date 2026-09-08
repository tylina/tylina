import type { EditorState } from '../types'
import {
  createSourceSelectionForRange,
  type SourceSelection
} from '../source-pane'
import type { MonacoWorkspaceSourceRepository } from './monaco-workspace-source-repository'

export interface AcceptedDocumentSourceSelection {
  workspaceId: string
  workspaceRevision: number
  filePath: string
  selection: SourceSelection
}

export interface DocumentSourceCommandContext {
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  workspaceId: string
  workspaceRevision: number
  filePath: string
  fileVersion: number
  source: string
  selection: SourceSelection
}

export function resolveDocumentSourceCommandContext({
  state,
  repository,
  acceptedSelection,
  allowSemanticTarget = false
}: {
  state: EditorState
  repository: MonacoWorkspaceSourceRepository
  acceptedSelection: AcceptedDocumentSourceSelection | null
  allowSemanticTarget?: boolean
}): {
  context: DocumentSourceCommandContext | null
  acceptedSelection: AcceptedDocumentSourceSelection | null
} {
  if (
    (!allowSemanticTarget &&
      (state.documentInvisibleSourceTarget || state.documentProviderCoarseTarget)) ||
    state.sourceLensPreview ||
    state.preamblePreview ||
    state.sourceComposition ||
    state.documentNodeDragPreview ||
    !(
      (state.mode === 'document' || state.mode === 'split') &&
      state.activeEditingSurface === 'document'
    )
  ) {
    return { context: null, acceptedSelection }
  }

  const snapshot = repository.getSnapshot()
  const filePath = state.selectedSourceRange?.filePath
  if (!filePath) {
    return { context: null, acceptedSelection }
  }
  const file = snapshot.files.get(filePath)
  if (!file) {
    return { context: null, acceptedSelection }
  }
  const source = file.text.getText()
  const stateSelection = createSourceSelectionForRange({
    source,
    mainFilePath: filePath,
    selectedSourceRange: state.selectedSourceRange
  })
  const hasCurrentAcceptedSelection =
    acceptedSelection?.workspaceId === snapshot.id &&
    acceptedSelection.workspaceRevision === snapshot.revision &&
    acceptedSelection.filePath === filePath
  const stateHasProjectedAcceptedRevision =
    state.workspace.sourceRevision === snapshot.sourceRevision
  const acceptedSelectionIsStale =
    hasCurrentAcceptedSelection &&
    stateHasProjectedAcceptedRevision &&
    (!stateSelection ||
      !isSameSourceSelection(stateSelection, acceptedSelection.selection))
  const nextAcceptedSelection =
    acceptedSelectionIsStale ? null : acceptedSelection
  const selection =
    hasCurrentAcceptedSelection && nextAcceptedSelection
      ? nextAcceptedSelection.selection
      : stateSelection
  if (!selection) {
    return {
      context: null,
      acceptedSelection: nextAcceptedSelection
    }
  }

  return {
    context: {
      state,
      repository,
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      filePath,
      fileVersion: file.version,
      source,
      selection
    },
    acceptedSelection: nextAcceptedSelection
  }
}

function isSameSourceSelection(
  left: SourceSelection,
  right: SourceSelection
): boolean {
  return left.start === right.start && left.end === right.end
}
