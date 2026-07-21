import type { WorkspaceState } from '@tylina/document-intelligence'

import type { EditorState } from '../types'
import { createSourceRangeForSelection } from '../source-pane'
import type {
  WorkspaceSourceChange,
  WorkspaceSourceSnapshot
} from './types'

export function createWorkspaceSourceFiles(
  workspace: WorkspaceState
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    Object.entries(workspace.files).map(([path, file]) => [path, file.contents])
  )
}

export function projectWorkspaceSourceSnapshot(
  state: EditorState,
  snapshot: WorkspaceSourceSnapshot
): EditorState {
  const invalidatesTransientEditing =
    snapshot.rootPath !== state.workspace.rootPath ||
    snapshot.revision !== state.workspace.sourceRevision
  const hadTransientEditing = Boolean(
    state.sourceLensPreview ||
    state.documentNodeDragPreview ||
    state.documentComposition ||
    state.documentAnchor
  )
  const files: WorkspaceState['files'] = Object.fromEntries(
    [...snapshot.files].map(([path, file]) => [
      path,
      { path, contents: file.text.getText() }
    ])
  )
  const resources: WorkspaceState['resources'] = Object.fromEntries(
    [...snapshot.resources].map(([path, resource]) => [path, { ...resource }])
  )
  const mainSource = files[snapshot.mainFilePath]?.contents
  if (mainSource === undefined) {
    throw new Error(`Workspace source snapshot has no main file: ${snapshot.mainFilePath}`)
  }

  return {
    ...state,
    activeSourceFilePath: files[state.activeSourceFilePath]
      ? state.activeSourceFilePath
      : snapshot.mainFilePath,
    workspace: {
      ...state.workspace,
      rootPath: snapshot.rootPath,
      mainFilePath: snapshot.mainFilePath,
      files,
      resources,
      sourceRevision: snapshot.revision
    },
    sourceLensPreview: invalidatesTransientEditing ? null : state.sourceLensPreview,
    documentNodeDragPreview: invalidatesTransientEditing
      ? null
      : state.documentNodeDragPreview,
    documentComposition: invalidatesTransientEditing ? null : state.documentComposition,
    documentAnchor: invalidatesTransientEditing ? null : state.documentAnchor,
    compileStatus: invalidatesTransientEditing && hadTransientEditing
      ? state.preview.kind === 'loading'
        ? 'first-render-pending'
        : 'compiling'
      : state.compileStatus,
    compileError: invalidatesTransientEditing && hadTransientEditing
      ? null
      : state.compileError
  }
}

export function projectWorkspaceSourceChange(
  state: EditorState,
  change: WorkspaceSourceChange
): EditorState {
  if (change.origin === 'workspace' || change.fileSetChanged) {
    return projectWorkspaceSourceSnapshot(state, change.snapshot)
  }
  if (
    state.workspace.rootPath !== change.snapshot.rootPath ||
    state.workspace.mainFilePath !== change.snapshot.mainFilePath
  ) {
    return projectWorkspaceSourceSnapshot(state, change.snapshot)
  }

  const files = { ...state.workspace.files }
  for (const fileChange of change.files) {
    const file = change.snapshot.files.get(fileChange.filePath)
    if (!file) {
      delete files[fileChange.filePath]
      continue
    }
    files[fileChange.filePath] = {
      path: fileChange.filePath,
      contents: file.text.getText()
    }
  }

  const mainSource = files[state.workspace.mainFilePath]?.contents
  if (mainSource === undefined) {
    throw new Error(`Workspace source change removed the main file: ${state.workspace.mainFilePath}`)
  }

  const historySelectionChange = change.files.find(
    (file) =>
      (file.isUndoing || file.isRedoing) &&
      file.resultingSelections !== null &&
      file.resultingSelections.length > 0
  )
  const resultingSelection = historySelectionChange?.resultingSelections?.[0]
  const resultingSource = historySelectionChange
    ? files[historySelectionChange.filePath]?.contents
    : undefined
  const selectedSourceRange =
    resultingSelection && resultingSource !== undefined && historySelectionChange
      ? createSourceRangeForSelection({
          source: resultingSource,
          mainFilePath: historySelectionChange.filePath,
          selection: {
            start: Math.min(resultingSelection.anchor, resultingSelection.head),
            end: Math.max(resultingSelection.anchor, resultingSelection.head)
          }
        })
      : state.selectedSourceRange
  const invalidatesTransientEditing =
    change.workspaceRevision !== state.workspace.sourceRevision
  const hadTransientEditing = Boolean(
    state.sourceLensPreview ||
    state.documentNodeDragPreview ||
    state.documentComposition ||
    state.documentAnchor
  )

  return {
    ...state,
    workspace: {
      ...state.workspace,
      files,
      resources: Object.fromEntries(
        [...change.snapshot.resources].map(([path, resource]) => [path, { ...resource }])
      ),
      sourceRevision: change.workspaceRevision
    },
    sourceLensPreview: invalidatesTransientEditing ? null : state.sourceLensPreview,
    documentNodeDragPreview: invalidatesTransientEditing
      ? null
      : state.documentNodeDragPreview,
    documentComposition: invalidatesTransientEditing ? null : state.documentComposition,
    documentAnchor: invalidatesTransientEditing ? null : state.documentAnchor,
    compileStatus: invalidatesTransientEditing && hadTransientEditing
      ? state.preview.kind === 'loading'
        ? 'first-render-pending'
        : 'compiling'
      : state.compileStatus,
    compileError: invalidatesTransientEditing && hadTransientEditing
      ? null
      : state.compileError,
    selectedSourceRange,
    ...(historySelectionChange
      ? {
          selectionLadderStack: [],
          selectedRenderedPositions: [],
          selectedRenderedSelectionBoxes: []
        }
      : {})
  }
}
