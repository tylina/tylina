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
  cancel(): void
}
