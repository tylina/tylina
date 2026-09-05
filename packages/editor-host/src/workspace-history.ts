export const WORKSPACE_HISTORY_CHANNELS = {
  show: 'tylina:workspace-history:show',
  record: 'tylina:workspace-history:record',
  list: 'tylina:workspace-history:list',
  read: 'tylina:workspace-history:read'
} as const

export const WORKSPACE_HISTORY_MAX_FILES_PER_SNAPSHOT = 2_048
export const WORKSPACE_HISTORY_MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024
export const WORKSPACE_HISTORY_MAX_PATH_BYTES = 64 * 1024

export type WorkspaceHistoryFileChangeKind = 'added' | 'modified' | 'deleted'

export interface WorkspaceHistoryFileChange {
  path: string
  kind: WorkspaceHistoryFileChangeKind
  addedLines: number
  removedLines: number
}

export interface WorkspaceHistoryAgentEditReference {
  agentId: string
  agentSessionId: string
  toolCallId: string
  filePath: string
}

export interface WorkspaceHistoryEntry {
  id: string
  createdAt: number
  updatedAt: number
  sourceRevision: number
  mainFilePath: string
  contentHash: string
  changes: WorkspaceHistoryFileChange[]
  checkpoint?: true
  agentEdits?: WorkspaceHistoryAgentEditReference[]
}

export interface WorkspaceHistoryRecordRequest {
  rootPath: string
  mainFilePath: string
  sourceRevision: number
  files: Record<string, string>
  mode?: 'checkpoint'
  agentEdit?: WorkspaceHistoryAgentEditReference
}

export interface WorkspaceHistoryReadRequest {
  rootPath: string
  id: string
}

export interface WorkspaceHistoryVersion {
  entry: WorkspaceHistoryEntry
  files: Record<string, string>
  previousFiles: Record<string, string> | null
}

export interface WorkspaceHistoryApi {
  storage?: 'browser' | 'session'
  record(request: WorkspaceHistoryRecordRequest): Promise<WorkspaceHistoryEntry | null>
  list(rootPath: string): Promise<WorkspaceHistoryEntry[]>
  read(request: WorkspaceHistoryReadRequest): Promise<WorkspaceHistoryVersion | null>
  onShow(handler: () => void): () => void
}

export function createWorkspaceHistoryFileChanges(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>
): WorkspaceHistoryFileChange[] {
  const paths = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...paths]
    .sort((left, right) => left.localeCompare(right, 'en'))
    .flatMap<WorkspaceHistoryFileChange>((path) => {
      const previous = before[path]
      const current = after[path]
      if (previous === current) return []
      if (previous === undefined) {
        return [{
          path,
          kind: 'added' as const,
          addedLines: splitHistoryLines(current ?? '').length,
          removedLines: 0
        }]
      }
      if (current === undefined) {
        return [{
          path,
          kind: 'deleted' as const,
          addedLines: 0,
          removedLines: splitHistoryLines(previous).length
        }]
      }

      const previousLines = splitHistoryLines(previous)
      const currentLines = splitHistoryLines(current)
      const { previousStart, previousEnd, currentStart, currentEnd } =
        createChangedHistoryLineRange(previousLines, currentLines)
      return [{
        path,
        kind: 'modified' as const,
        addedLines: currentEnd - currentStart,
        removedLines: previousEnd - previousStart
      }]
    })
}

export function splitHistoryLines(text: string): string[] {
  if (!text) return []
  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

export function createChangedHistoryLineRange(
  previousLines: readonly string[],
  currentLines: readonly string[]
): {
  previousStart: number
  previousEnd: number
  currentStart: number
  currentEnd: number
} {
  let start = 0
  while (
    start < previousLines.length &&
    start < currentLines.length &&
    previousLines[start] === currentLines[start]
  ) {
    start += 1
  }

  let previousEnd = previousLines.length
  let currentEnd = currentLines.length
  while (
    previousEnd > start &&
    currentEnd > start &&
    previousLines[previousEnd - 1] === currentLines[currentEnd - 1]
  ) {
    previousEnd -= 1
    currentEnd -= 1
  }

  return {
    previousStart: start,
    previousEnd,
    currentStart: start,
    currentEnd
  }
}
