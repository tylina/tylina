import type { WorkspaceState } from '@tylina/document-intelligence'

import type { EditorState } from '../types'
import {
  rebaseDocumentInlineMarkupSourceProjection
} from '../state/document-inline-markup-projection'
import { createSourceRangeForSelection } from '../source-pane'
import type {
  WorkspaceSourceCompositionPreview,
  WorkspaceSourceChange,
  WorkspaceSourceEvent,
  WorkspaceSourceResource,
  WorkspaceSourceSnapshot
} from './types'

const projectedWorkspaceResources = new WeakMap<
  ReadonlyMap<string, WorkspaceSourceResource>,
  WorkspaceState['resources']
>()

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
    snapshot.sourceRevision !== state.workspace.sourceRevision
  const hadTransientEditing = Boolean(
    state.sourceLensPreview ||
    state.preamblePreview ||
    state.sourceComposition ||
    state.documentNodeDragPreview ||
    state.documentComposition ||
    state.documentInlineMarkupProjection ||
    state.documentAnchor ||
    state.externalEditTransition
  )
  const files: WorkspaceState['files'] = Object.fromEntries(
    [...snapshot.files].map(([path, file]) => [
      path,
      { path, contents: file.text.getText() }
    ])
  )
  const resources = projectWorkspaceSourceResources(snapshot.resources)
  if (snapshot.mainFilePath === null) throw new Error('Cannot project a workspace without main into a Document surface')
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
      folders: [...snapshot.folders], entryModes: { ...snapshot.entryModes },
      resources,
      filePaths: projectWorkspaceFilePaths(state.workspace, snapshot),
      sourceRevision: snapshot.sourceRevision
    },
    sourceLensPreview: invalidatesTransientEditing ? null : state.sourceLensPreview,
    preamblePreview: invalidatesTransientEditing ? null : state.preamblePreview,
    sourceComposition: invalidatesTransientEditing ? null : state.sourceComposition,
    documentNodeDragPreview: invalidatesTransientEditing
      ? null
      : state.documentNodeDragPreview,
    documentComposition: invalidatesTransientEditing ? null : state.documentComposition,
    documentInlineMarkupProjection: invalidatesTransientEditing
      ? null
      : state.documentInlineMarkupProjection,
    documentAnchor: invalidatesTransientEditing ? null : state.documentAnchor,
    documentAnchorPageCountRecovery: invalidatesTransientEditing
      ? null
      : state.documentAnchorPageCountRecovery,
    externalEditTransition: invalidatesTransientEditing
      ? null
      : state.externalEditTransition,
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

function projectWorkspaceFilePaths(workspace: WorkspaceState, snapshot: WorkspaceSourceSnapshot): string[] {
  return [...new Set([
    ...(workspace.rootPath === snapshot.rootPath ? workspace.filePaths ?? [] : [])
      .filter((path) => (!workspace.files[path] && !workspace.resources[path]) ||
        snapshot.files.has(path) || snapshot.resources.has(path)),
    ...snapshot.files.keys(), ...snapshot.resources.keys()
  ])]
}

function projectWorkspaceSourceResources(
  resources: WorkspaceSourceSnapshot['resources']
): WorkspaceState['resources'] {
  const cached = projectedWorkspaceResources.get(resources)
  if (cached) return cached
  const projected = Object.fromEntries(
    [...resources].map(([path, resource]) => [path, { ...resource }])
  )
  projectedWorkspaceResources.set(resources, projected)
  return projected
}

export function projectWorkspaceSourceChange(
  state: EditorState,
  change: WorkspaceSourceEvent
): EditorState {
  if (change.origin === 'composition-preview') {
    return projectWorkspaceSourceCompositionPreview(state, change)
  }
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
    change.snapshot.sourceRevision !== state.workspace.sourceRevision
  const documentInlineMarkupProjection =
    invalidatesTransientEditing
      ? rebaseInlineMarkupProjectionForSourceChange(state, change, files)
      : state.documentInlineMarkupProjection
  const hadTransientEditing = Boolean(
    state.sourceLensPreview ||
    state.preamblePreview ||
    state.sourceComposition ||
    state.documentNodeDragPreview ||
    state.documentComposition ||
    state.documentInlineMarkupProjection ||
    state.documentAnchor ||
    state.externalEditTransition
  )

  return {
    ...state,
    workspace: {
      ...state.workspace,
      files,
      resources: change.resourcesChanged
        ? Object.fromEntries(
            [...change.snapshot.resources].map(([path, resource]) => [
              path,
              { ...resource }
            ])
          )
        : state.workspace.resources,
      filePaths: change.resourcesChanged
        ? projectWorkspaceFilePaths(state.workspace, change.snapshot) : state.workspace.filePaths,
      sourceRevision: change.snapshot.sourceRevision
    },
    sourceLensPreview: invalidatesTransientEditing ? null : state.sourceLensPreview,
    preamblePreview: invalidatesTransientEditing ? null : state.preamblePreview,
    sourceComposition: invalidatesTransientEditing ? null : state.sourceComposition,
    documentNodeDragPreview: invalidatesTransientEditing
      ? null
      : state.documentNodeDragPreview,
    documentComposition: invalidatesTransientEditing ? null : state.documentComposition,
    documentInlineMarkupProjection,
    documentAnchor: invalidatesTransientEditing ? null : state.documentAnchor,
    externalEditTransition: invalidatesTransientEditing
      ? null
      : state.externalEditTransition,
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

function projectWorkspaceSourceCompositionPreview(
  state: EditorState,
  preview: WorkspaceSourceCompositionPreview
): EditorState {
  if (
    preview.rootPath !== state.workspace.rootPath ||
    preview.mainFilePath !== state.workspace.mainFilePath ||
    preview.sourceRevision !== state.workspace.sourceRevision
  ) {
    return state
  }

  const canonicalSource = state.workspace.files[preview.filePath]?.contents
  if (canonicalSource === undefined) {
    return state
  }

  const activePreview = state.sourceComposition
  const sameSession =
    activePreview?.filePath === preview.filePath &&
    activePreview.startModelVersion === preview.startModelVersion
  if (
    sameSession &&
    activePreview.currentModelVersion >= preview.currentModelVersion
  ) {
    return state
  }

  const draftSource = preview.text.getText()
  if (draftSource === canonicalSource) {
    if (!sameSession || !activePreview) {
      return state
    }
    return {
      ...state,
      sourceComposition: null,
      documentInlineMarkupProjection: null,
      documentAnchor: activePreview.originalDocumentAnchor
    }
  }

  return {
    ...state,
    sourceComposition: {
      kind: 'source-composition-preview',
      filePath: preview.filePath,
      startModelVersion: preview.startModelVersion,
      currentModelVersion: preview.currentModelVersion,
      draftSource,
      originalDocumentAnchor: sameSession && activePreview
        ? activePreview.originalDocumentAnchor
        : state.documentAnchor
    },
    documentInlineMarkupProjection: null,
    documentAnchor: null,
    compileError: null
  }
}

function rebaseInlineMarkupProjectionForSourceChange(
  state: EditorState,
  change: WorkspaceSourceChange,
  files: WorkspaceState['files']
): EditorState['documentInlineMarkupProjection'] {
  const projection =
    state.documentInlineMarkupProjection ??
    state.documentComposition?.originalDocumentInlineMarkupProjection
  if (
    !projection ||
    projection.sourceRevision !== state.workspace.sourceRevision ||
    change.origin === 'undo' ||
    change.origin === 'redo' ||
    change.origin === 'workspace'
  ) {
    return null
  }
  const fileChange = change.files.find((file) =>
    file.filePath === projection.filePath
  )
  const previousSource =
    state.workspace.files[projection.filePath]?.contents
  const nextSource = files[projection.filePath]?.contents
  if (!fileChange || previousSource === undefined || nextSource === undefined) {
    return null
  }

  return rebaseDocumentInlineMarkupSourceProjection({
    projection,
    previousSource,
    nextSource,
    nextSourceRevision: change.snapshot.sourceRevision,
    changes: fileChange.changes
  })
}
