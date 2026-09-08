import { equalWorkspaceEntryModes } from '@tylina/editor-host/workspace-entry-modes'
import {
  normalizeDocumentFileNavigationPolicy,
  type EditorState
} from '../editor/state'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'

export function applyWorkspaceFolderRefreshToEditorState(
  state: EditorState,
  record: PersistedWorkspaceRecord,
  { changedPaths = null }: { changedPaths?: readonly string[] | null } = {}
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
  const confirmsCurrentLoadedText = watcherConfirmsCurrentLoadedText({
    currentFiles: state.workspace.files,
    nextFiles: files,
    rootPath: record.rootPath,
    folderPaths: record.folders ?? [],
    changedPaths
  })
  const hasFoldersChanged = !areWorkspacePathListsEqual(state.workspace.folders ?? [], record.folders ?? [])
  const changesCompileInput = hasFilesChanged || hasResourcesChanged || hasFilePathsChanged || hasFoldersChanged ||
    (hasDiskRevisionChanged && !confirmsCurrentLoadedText) || hasRootAccessChanged ||
    state.workspace.mainFilePath !== mainFilePath
  if (
    equalWorkspaceEntryModes(state.workspace.entryModes, record.entryModes) &&
    !hasFoldersChanged &&
    !hasFilesChanged &&
    !hasResourcesChanged &&
    !hasFilePathsChanged &&
    (!hasDiskRevisionChanged || confirmsCurrentLoadedText) &&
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
      filePaths, folders: record.folders, entryModes: record.entryModes,
      files,
      resources,
      sourceRevision: state.workspace.sourceRevision + (changesCompileInput ? 1 : 0)
    }
  }
}

function watcherConfirmsCurrentLoadedText({
  currentFiles,
  nextFiles,
  rootPath,
  folderPaths,
  changedPaths
}: {
  currentFiles: EditorState['workspace']['files']
  nextFiles: EditorState['workspace']['files']
  rootPath: string
  folderPaths: readonly string[]
  changedPaths: readonly string[] | null
}): boolean {
  if (!changedPaths || changedPaths.length === 0) return false

  const currentFilesByKey = new Map(
    Object.entries(currentFiles).map(([path, file]) => [createWorkspacePathKey(path), file])
  )
  const nextFilesByKey = new Map(
    Object.entries(nextFiles).map(([path, file]) => [createWorkspacePathKey(path), file])
  )
  const folderKeys = new Set(
    [rootPath, ...folderPaths].map((path) => createWorkspacePathKey(path))
  )
  let confirmedTextPath = false

  for (const path of changedPaths) {
    const pathKey = createWorkspacePathKey(path)
    const currentFile = currentFilesByKey.get(pathKey)
    const nextFile = nextFilesByKey.get(pathKey)
    if (currentFile && nextFile?.contents === currentFile.contents) {
      confirmedTextPath = true
      continue
    }
    if (!folderKeys.has(pathKey)) return false
  }
  return confirmedTextPath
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
