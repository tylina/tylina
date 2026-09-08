import type { WorkspaceState } from '@tylina/document-intelligence'

import {
  WORKSPACE_HISTORY_MAX_FILES_PER_SNAPSHOT,
  WORKSPACE_HISTORY_MAX_PATH_BYTES,
  WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES,
  type WorkspaceHistoryRecordRequest,
  type WorkspaceHistoryVersion
} from '@tylina/editor-host/workspace-history'
import type {
  MonacoWorkspaceTextEditCommand
} from '../editor/source-repository/monaco-workspace-source-repository'
import type { WorkspaceSourceSnapshot } from '../editor/source-repository'
import type { EditorState } from '../editor/state'

export { createSourceDiffLines as createWorkspaceHistoryDiffLines, type SourceDiffLine as WorkspaceHistoryDiffLine } from '../versioning/source-diff'

export type WorkspaceHistoryRestorePlan =
  | { status: 'ready'; command: MonacoWorkspaceTextEditCommand }
  | { status: 'noop' }
  | { status: 'incompatible' }


export function isWorkspaceHistoryAvailable({
  hasWorkspaceHistoryApi,
  hasLoadedWorkspaceSession,
  isBrowsingWorkspaceWithoutMain
}: {
  hasWorkspaceHistoryApi: boolean
  hasLoadedWorkspaceSession: boolean
  isBrowsingWorkspaceWithoutMain: boolean
}): boolean {
  return (
    hasWorkspaceHistoryApi &&
    hasLoadedWorkspaceSession &&
    !isBrowsingWorkspaceWithoutMain
  )
}

export function createWorkspaceHistoryRecordRequest(
  workspace: WorkspaceState
): WorkspaceHistoryRecordRequest | null {
  const files = Object.entries(workspace.files)
  if (files.length === 0 || files.length > WORKSPACE_HISTORY_MAX_FILES_PER_SNAPSHOT) return null
  const encoder = new TextEncoder()
  let pathByteLength = 0
  let minimumByteLength = 0
  let maximumByteLength = 0
  for (const [path, file] of files) {
    const currentPathByteLength = encoder.encode(path).byteLength
    pathByteLength += currentPathByteLength
    if (pathByteLength > WORKSPACE_HISTORY_MAX_PATH_BYTES) return null
    minimumByteLength += currentPathByteLength + file.contents.length
    maximumByteLength += currentPathByteLength + file.contents.length * 3
  }
  if (minimumByteLength > WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES) return null
  if (
    maximumByteLength > WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES &&
    files.reduce(
      (total, [path, file]) =>
        total + encoder.encode(path).byteLength + encoder.encode(file.contents).byteLength,
      0
    ) > WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES
  ) return null
  return {
    rootPath: workspace.rootPath,
    mainFilePath: workspace.mainFilePath,
    sourceRevision: workspace.sourceRevision,
    files: Object.fromEntries(files.map(([path, file]) => [path, file.contents]))
  }
}

export function createWorkspaceHistoryRestorePlan({
  snapshot,
  version
}: {
  snapshot: WorkspaceSourceSnapshot
  version: WorkspaceHistoryVersion
}): WorkspaceHistoryRestorePlan {
  const currentPaths = [...snapshot.files.keys()].sort(comparePaths)
  const versionPaths = Object.keys(version.files).sort(comparePaths)
  const currentPathSet = new Set(currentPaths)
  const versionPathSet = new Set(versionPaths)
  const createFiles = versionPaths
    .filter((filePath) => !currentPathSet.has(filePath))
    .map((filePath) => ({ filePath, contents: version.files[filePath] ?? '' }))
  const deleteFiles = currentPaths
    .filter((filePath) => !versionPathSet.has(filePath))
    .map((filePath) => ({
      filePath,
      fileVersion: snapshot.files.get(filePath)?.version ?? -1
    }))
  const nextMainFilePath = snapshot.mainFilePath !== null && versionPathSet.has(snapshot.mainFilePath)
    ? snapshot.mainFilePath
    : version.entry.mainFilePath
  if (
    !versionPathSet.has(nextMainFilePath) ||
    createFiles.some(({ filePath }) => snapshot.resources.has(filePath))
  ) {
    return { status: 'incompatible' }
  }

  const files = currentPaths.flatMap((filePath) => {
    const file = snapshot.files.get(filePath)
    const replacement = version.files[filePath]
    if (!file || replacement === undefined || file.text.getText() === replacement) return []
    return [{
      filePath,
      fileVersion: file.version,
      edits: [{ start: 0, end: file.text.getText().length, insert: replacement }]
    }]
  })
  if (files.length === 0 && createFiles.length === 0 && deleteFiles.length === 0) {
    return { status: 'noop' }
  }

  return {
    status: 'ready',
    command: {
      workspaceId: snapshot.id,
      workspaceRevision: snapshot.revision,
      label: 'Restore version',
      code: 'tylina.workspaceHistory.restore',
      files,
      createFiles,
      deleteFiles,
      ...(nextMainFilePath !== snapshot.mainFilePath ? { mainFilePath: nextMainFilePath } : {})
    }
  }
}

export function clearWorkspaceHistoryRestoreFeedback(state: EditorState): EditorState {
  return {
    ...state,
    sourceLensPreview: null,
    preamblePreview: null,
    sourceComposition: null,
    documentNodeDragPreview: null,
    documentComposition: null,
    documentInlineMarkupProjection: null,
    documentAnchor: null,
    externalEditTransition: null,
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


function comparePaths(left: string, right: string): number {
  return left.localeCompare(right, 'en')
}
