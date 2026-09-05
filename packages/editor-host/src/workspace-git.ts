/** Git is an explicit version boundary, separate from autosave and edit history. */
export interface WorkspaceGitAuthor { name: string; email: string }
export interface WorkspaceGitChange {
  path: string
  kind: 'added' | 'modified' | 'deleted'
  before: string | null
  after: string | null
}
export interface WorkspaceGitStatus {
  rootPath: string
  revision: number
  repository: boolean
  branch: string | null
  remote: string | null
  head: string | null
  outgoing?: boolean
  staged: WorkspaceGitChange[]
  unstaged: WorkspaceGitChange[]
  commits: { oid: string; message: string; timestamp: number }[]
}
export interface WorkspaceGitDiff {
  path: string
  before: { text: string | null; size: number } | null
  after: { text: string | null; size: number } | null
}
export interface WorkspaceGitApi {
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
  pullDiff?(request: { id: string; path: string; side?: 'local' | 'remote' | 'base' }): Promise<WorkspaceGitDiff & { suggestion?: string }>
  applyPull?(request: { id: string; choices: Record<string, WorkspaceGitMergeChoice>; author: WorkspaceGitAuthor }): Promise<void>
  dismissPull?(id: string): void
  branches?(rootPath: string, page: number): Promise<{ names: string[]; more: boolean }>
  openBranch?(rootPath: string, branch: string): Promise<void>
  cancel(): void
}

export interface WorkspaceGitPullPreview {
  id: string
  rootPath: string
  remoteCommit: string
  mergeCommit: boolean
  changes: WorkspaceGitChange[]
  conflicts: { path: string; kind: 'content' | 'binary' | 'delete-modify' | 'file-directory';
    base: string[]; local: string[]; remote: string[] }[]
}
export type WorkspaceGitMergeChoice = 'local' | 'remote' | 'base' | { text: string }
