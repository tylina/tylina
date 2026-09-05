import type { WorkspaceState } from '@tylina/document-intelligence'

import {
  createChangedHistoryLineRange,
  splitHistoryLines,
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

const DIFF_CONTEXT_LINES = 3
const DIFF_CHANGED_LINE_LIMIT = 160

export type WorkspaceHistoryRestorePlan =
  | { status: 'ready'; command: MonacoWorkspaceTextEditCommand }
  | { status: 'noop' }
  | { status: 'incompatible' }

export interface WorkspaceHistoryDiffLine {
  kind: 'context' | 'added' | 'removed' | 'omitted'
  text: string
  previousLine: number | null
  currentLine: number | null
}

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
  const nextMainFilePath = versionPathSet.has(snapshot.mainFilePath)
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

export function createWorkspaceHistoryDiffLines(
  previousText: string,
  currentText: string,
  { fullFile = false }: { fullFile?: boolean } = {}
): WorkspaceHistoryDiffLine[] {
  const previousLines = splitHistoryLines(previousText)
  const currentLines = splitHistoryLines(currentText)
  const range = createChangedHistoryLineRange(previousLines, currentLines)
  const prefixStart = fullFile
    ? 0
    : Math.max(0, range.previousStart - DIFF_CONTEXT_LINES)
  const suffixLength = fullFile
    ? Math.max(
        previousLines.length - range.previousEnd,
        currentLines.length - range.currentEnd
      )
    : Math.min(
        DIFF_CONTEXT_LINES,
        previousLines.length - range.previousEnd,
        currentLines.length - range.currentEnd
      )
  const lines: WorkspaceHistoryDiffLine[] = []

  for (let index = prefixStart; index < range.previousStart; index += 1) {
    lines.push(contextLine(previousLines[index] ?? '', index, index))
  }
  appendChangedLines({
    target: lines,
    kind: 'removed',
    lines: previousLines,
    start: range.previousStart,
    end: range.previousEnd,
    otherLine: range.currentStart,
    lineLimit: fullFile ? Number.POSITIVE_INFINITY : DIFF_CHANGED_LINE_LIMIT
  })
  appendChangedLines({
    target: lines,
    kind: 'added',
    lines: currentLines,
    start: range.currentStart,
    end: range.currentEnd,
    otherLine: range.previousStart,
    lineLimit: fullFile ? Number.POSITIVE_INFINITY : DIFF_CHANGED_LINE_LIMIT
  })
  for (let offset = 0; offset < suffixLength; offset += 1) {
    lines.push(contextLine(
      currentLines[range.currentEnd + offset] ??
        previousLines[range.previousEnd + offset] ??
        '',
      range.previousEnd + offset,
      range.currentEnd + offset
    ))
  }
  return lines
}

function appendChangedLines({
  target,
  kind,
  lines,
  start,
  end,
  otherLine,
  lineLimit
}: {
  target: WorkspaceHistoryDiffLine[]
  kind: 'added' | 'removed'
  lines: readonly string[]
  start: number
  end: number
  otherLine: number
  lineLimit: number
}): void {
  const visibleEnd = Math.min(end, start + lineLimit)
  for (let index = start; index < visibleEnd; index += 1) {
    target.push({
      kind,
      text: lines[index] ?? '',
      previousLine: kind === 'removed' ? index + 1 : null,
      currentLine: kind === 'added' ? index + 1 : null
    })
  }
  if (visibleEnd < end) {
    target.push({
      kind: 'omitted',
      text: `${end - visibleEnd} lines omitted`,
      previousLine: kind === 'removed' ? visibleEnd + 1 : otherLine + 1,
      currentLine: kind === 'added' ? visibleEnd + 1 : otherLine + 1
    })
  }
}

function contextLine(
  text: string,
  previousIndex: number,
  currentIndex: number
): WorkspaceHistoryDiffLine {
  return {
    kind: 'context',
    text,
    previousLine: previousIndex + 1,
    currentLine: currentIndex + 1
  }
}

function comparePaths(left: string, right: string): number {
  return left.localeCompare(right, 'en')
}
