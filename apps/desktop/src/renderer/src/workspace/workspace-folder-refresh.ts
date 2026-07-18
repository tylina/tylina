import {
  normalizeDocumentFileNavigationPolicy,
  type EditorState
} from '../editor/state'
import type { PersistedWorkspaceRecord } from '../../../shared/workspace-persistence'

export function applyWorkspaceFolderRefreshToEditorState(
  state: EditorState,
  record: PersistedWorkspaceRecord
): EditorState {
  if (
    state.workspace.rootPath !== record.rootPath ||
    !record.mainFilePath ||
    !record.files[record.mainFilePath]
  ) {
    return state
  }

  const files: EditorState['workspace']['files'] = Object.fromEntries(
    Object.entries(record.files).map(([path, file]) => [path, { ...file }])
  )
  const resources: EditorState['workspace']['resources'] = Object.fromEntries(
    Object.entries(record.resources).map(([path, resource]) => [path, { ...resource }])
  )
  const filePaths = record.filePaths ?? Object.keys(files)
  const hasFilesChanged = !areWorkspaceFileRecordsEqual(state.workspace.files, files)
  const hasResourcesChanged = !areWorkspaceResourceRecordsEqual(state.workspace.resources, resources)
  const hasFilePathsChanged = !areWorkspacePathListsEqual(
    state.workspace.filePaths ?? Object.keys(state.workspace.files),
    filePaths
  )
  const hasDiskRevisionChanged = state.workspace.diskRevision !== record.diskRevision
  const hasRootAccessChanged = state.workspace.rootAccess !== record.rootAccess
  const mainFilePath = record.mainFilePath
  const activeSourceFilePath =
    record.activeSourceFilePath && files[record.activeSourceFilePath]
      ? record.activeSourceFilePath
      : files[state.activeSourceFilePath]
        ? state.activeSourceFilePath
        : mainFilePath
  if (
    !hasFilesChanged &&
    !hasResourcesChanged &&
    !hasFilePathsChanged &&
    !hasDiskRevisionChanged &&
    !hasRootAccessChanged &&
    state.workspace.mainFilePath === mainFilePath &&
    state.activeSourceFilePath === activeSourceFilePath
  ) {
    return state
  }

  return {
    ...state,
    activeSourceFilePath,
    documentFileNavigationPolicy: normalizeDocumentFileNavigationPolicy({
      policy: record.documentFileNavigationPolicy ?? state.documentFileNavigationPolicy,
      filePaths
    }),
    workspace: {
      ...state.workspace,
      mainFilePath,
      rootAccess: record.rootAccess,
      diskRevision: record.diskRevision,
      filePaths,
      files,
      resources,
      sourceRevision: state.workspace.sourceRevision + 1
    }
  }
}

function areWorkspacePathListsEqual(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((path, index) => path === right[index])
}

function areWorkspaceFileRecordsEqual(
  left: EditorState['workspace']['files'],
  right: PersistedWorkspaceRecord['files']
): boolean {
  const paths = Object.keys(left)
  return (
    paths.length === Object.keys(right).length &&
    paths.every((path) => left[path]?.contents === right[path]?.contents)
  )
}

function areWorkspaceResourceRecordsEqual(
  left: EditorState['workspace']['resources'],
  right: PersistedWorkspaceRecord['resources']
): boolean {
  const paths = Object.keys(left)
  return (
    paths.length === Object.keys(right).length &&
    paths.every(
      (path) =>
        left[path]?.kind === right[path]?.kind &&
        left[path]?.contentsBase64 === right[path]?.contentsBase64
    )
  )
}
