import type {
  WorkspaceHistoryApi,
  WorkspaceHistoryRecordRequest
} from '@tylina/editor-host/workspace-history'
import type { GitParagraphHistoryAnchor } from '../git/paragraph-history'

export interface WorkspaceHistoryReviewTarget {
  rootPath: string
  entryId: string
  filePath: string
}

export interface WorkspaceHistoryOpenRequest {
  id: number
  target: WorkspaceHistoryReviewTarget | null
  view?: 'edits' | 'git'
  gitCommit?: string | null
  gitParagraph?: GitParagraphHistoryAnchor | null
}

export interface WorkspaceHistoryCaptureContext {
  api: WorkspaceHistoryApi
  getSnapshot(): WorkspaceHistoryRecordRequest | null
  workspaceRootPath: string
  sourceRevision: number
  stable: boolean
}
