/** Git is an explicit version boundary, separate from autosave and edit history. */
export const WORKSPACE_GIT_CHANNELS = {
  show: 'tylina:workspace-git:show',
  changed: 'tylina:workspace-git:changed',
  status: 'tylina:workspace-git:status',
  initialize: 'tylina:workspace-git:initialize',
  stage: 'tylina:workspace-git:stage',
  unstage: 'tylina:workspace-git:unstage',
  commit: 'tylina:workspace-git:commit',
  push: 'tylina:workspace-git:push',
  preparePull: 'tylina:workspace-git:prepare-pull',
  pullDiff: 'tylina:workspace-git:pull-diff',
  pullSnapshot: 'tylina:workspace-git:pull-snapshot',
  applyPull: 'tylina:workspace-git:apply-pull',
  dismissPull: 'tylina:workspace-git:dismiss-pull',
  cancel: 'tylina:workspace-git:cancel',
  diff: 'tylina:workspace-git:diff',
  historyList: 'tylina:workspace-git:history-list',
  historyRead: 'tylina:workspace-git:history-read',
  historyDiff: 'tylina:workspace-git:history-diff',
  historyPathDiff: 'tylina:workspace-git:history-path-diff',
  historySnapshot: 'tylina:workspace-git:history-snapshot',
  branches: 'tylina:workspace-git:branches',
  openBranch: 'tylina:workspace-git:open-branch',
  createBranch: 'tylina:workspace-git:create-branch'
} as const

export interface WorkspaceGitAuthor { name: string; email: string }
export interface WorkspaceGitChange {
  path: string
  kind: 'added' | 'modified' | 'deleted'
  before: string | null
  after: string | null
}
export interface WorkspaceGitStatus {
  /** Authorized opened workspace; requests keep using this path. */
  rootPath: string
  availability?: 'ready' | 'workspace-required'
  /** Native Git may discover a repository above the opened folder. */
  repoRootPath?: string
  revision: number
  repository: boolean
  branch: string | null
  remote: string | null
  head: string | null
  outgoing?: boolean
  remoteCapabilities?: { pull: boolean; push: boolean; account: boolean }
  staged: WorkspaceGitChange[]
  unstaged: WorkspaceGitChange[]
  /** Commits reachable from HEAD but not from the current branch's tracked upstream. */
  commits: { oid: string; message: string; timestamp: number }[]
}
export interface WorkspaceGitDiff {
  path: string
  before: { text: string | null; size: number } | null
  after: { text: string | null; size: number } | null
}
export interface WorkspaceGitApi {
  /** Set by native adapters whose repository and files live on the local filesystem. */
  localNative?: boolean
  history?: WorkspaceGitHistoryApi
  onShow(handler: () => void): () => void
  onChange(handler: (rootPath: string) => void): () => void
  status(rootPath: string): Promise<WorkspaceGitStatus>
  initialize(rootPath: string): Promise<void>
  stage(request: { rootPath: string; revision: number; changes: WorkspaceGitChange[] }): Promise<void>
  unstage(request: { rootPath: string; revision: number; paths: string[] }): Promise<void>
  commit(request: { rootPath: string; revision: number; message: string; author: WorkspaceGitAuthor }): Promise<void>
  diff(request: { rootPath: string; change: WorkspaceGitChange; area: 'staged' | 'unstaged' }): Promise<WorkspaceGitDiff>
  author(): WorkspaceGitAuthor | null
  account?: {
    current(): { login: string } | null
    connect(token: string): Promise<void>
    disconnect(): void
  }
  push?(rootPath: string): Promise<void>
  preparePull?(rootPath: string): Promise<WorkspaceGitPullPreview | null>
  pullDiff?(request: { id: string; rootPath: string; path: string; side?: 'local' | 'remote' | 'base' }): Promise<WorkspaceGitDiff & { suggestion?: string }>
  pullSnapshot?(request: { id: string; rootPath: string }): Promise<WorkspaceGitPullSnapshot>
  applyPull?(request: { id: string; rootPath: string; choices: Record<string, WorkspaceGitMergeChoice>; author: WorkspaceGitAuthor }): Promise<void>
  dismissPull?(request: { id: string; rootPath: string }): void
  branches?(rootPath: string, page: number): Promise<{ names: string[]; more: boolean }>
  openBranch?(rootPath: string, branch: string): Promise<void>
  createBranch?(request: { rootPath: string; name: string }): Promise<void>
  cancel(): void
}

export interface WorkspaceGitPullPreview {
  id: string
  rootPath: string
  remoteCommit: string
  mergeCommit: boolean
  changes: WorkspaceGitChange[]
  conflicts: { path: string; kind: 'content' | 'binary' | 'delete-modify' | 'file-directory' | 'rename';
    base: string[]; local: string[]; remote: string[] }[]
}
export type WorkspaceGitMergeChoice = 'local' | 'remote' | 'base' | { text: string }

export interface WorkspaceGitPullSnapshot {
  /** Exact local HEAD and reviewed pull-result trees, both scoped to the opened workspace. */
  comparison: WorkspaceGitSnapshotComparison
  /** Repository-relative directory containing the opened workspace, or an empty string. */
  repositoryPathPrefix: string
}

export interface WorkspaceGitCommitSummary {
  oid: string
  parents: string[]
  author: WorkspaceGitAuthor
  timestamp: number
  message: string
  unpublished: boolean
}
export interface WorkspaceGitCommit extends WorkspaceGitCommitSummary { tree: string }
export interface WorkspaceGitHistoryCursor { commit: string; page?: number }
export interface WorkspaceGitCommitDetail {
  commit: WorkspaceGitCommit
  parent: string | null
  changes: WorkspaceGitChange[]
}
export interface WorkspaceGitSnapshotEntry {
  /** Canonical path relative to the opened workspace, not the enclosing repository. */
  path: string
  mode: number
  size: number
  text?: string
  contentsBase64?: string
}
export interface WorkspaceGitTreeSnapshot {
  oid: string | null
  entries: WorkspaceGitSnapshotEntry[]
}
export interface WorkspaceGitSnapshotComparison {
  before: WorkspaceGitTreeSnapshot
  after: WorkspaceGitTreeSnapshot
}
export interface WorkspaceGitHistoryApi {
  list(request: { rootPath: string; cursor?: WorkspaceGitHistoryCursor }, signal?: AbortSignal): Promise<{
    commits: WorkspaceGitCommitSummary[]; nextCursor: WorkspaceGitHistoryCursor | null
  }>
  read(request: { rootPath: string; oid: string; parent?: number }, signal?: AbortSignal): Promise<WorkspaceGitCommitDetail>
  diff(request: { rootPath: string; oid: string; parent?: number; path: string }, signal?: AbortSignal): Promise<WorkspaceGitDiff>
  /** Returns null when the exact path is unchanged against the selected parent. */
  pathDiff(request: { rootPath: string; oid: string; parent?: number; path: string }, signal?: AbortSignal): Promise<WorkspaceGitDiff | null>
  snapshot(request: { rootPath: string; oid: string; parent?: number }, signal?: AbortSignal): Promise<WorkspaceGitSnapshotComparison>
}
