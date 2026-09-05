import type { RepositoryCheckout } from '@tylina/editor-host/workspace-address'
import type { WorkspaceGitChange } from '@tylina/editor-host/workspace-git'
import { gitCommitBytes, gitObject, gitTreeObjects, type GitAuthor, type GitCommit, type GitFile, type GitObject } from './objects'

export interface LocalGitCommit extends GitCommit { oid: string; parentTree: string; changes: (GitFile | { path: string; sha: null })[] }
export interface GitRepositoryState {
  rootPath: string
  revision: number
  remote: RepositoryCheckout | null
  head: { commit: string | null; tree: string; files: GitFile[] }
  index: GitFile[]
  commits: LocalGitCommit[]
}
export function initializeGit(rootPath: string, remote: RepositoryCheckout | null): GitRepositoryState {
  const files = remote?.files ?? []
  return { rootPath, revision: 0, remote, head: { commit: remote?.commit ?? null,
    tree: remote?.tree ?? '4b825dc642cb6eb9a060e54bf8d69288fbee4904', files }, index: files, commits: [] }
}
export function gitChanges(before: readonly GitFile[], after: readonly GitFile[]): WorkspaceGitChange[] {
  const left = new Map(before.map((file) => [file.path, file]))
  const right = new Map(after.map((file) => [file.path, file]))
  return [...new Set([...left.keys(), ...right.keys()])].sort().flatMap((path) => {
    const old = left.get(path), next = right.get(path)
    return old?.sha === next?.sha && old?.mode === next?.mode ? [] : [{ path, before: old?.sha ?? null,
      after: next?.sha ?? null, kind: !old ? 'added' as const : !next ? 'deleted' as const : 'modified' as const }]
  })
}
export function stageGit(state: GitRepositoryState, worktree: readonly GitFile[], changes: WorkspaceGitChange[]): GitRepositoryState {
  const actual = new Map(gitChanges(state.index, worktree).map((change) => [change.path, change]))
  const current = new Map(worktree.map((file) => [file.path, file]))
  const index = new Map(state.index.map((file) => [file.path, file]))
  for (const change of changes) {
    const latest = actual.get(change.path)
    if (!latest || latest.before !== change.before || latest.after !== change.after) {
      throw new Error('This file changed while you were reviewing it. Refresh the changes and try again.')
    }
    const file = current.get(change.path)
    if (file) index.set(change.path, file); else index.delete(change.path)
  }
  return { ...state, revision: state.revision + 1, index: [...index.values()] }
}
export function unstageGit(state: GitRepositoryState, paths: string[]): GitRepositoryState {
  const head = new Map(state.head.files.map((file) => [file.path, file]))
  const index = new Map(state.index.map((file) => [file.path, file]))
  for (const path of paths) { const file = head.get(path); if (file) index.set(path, file); else index.delete(path) }
  return { ...state, revision: state.revision + 1, index: [...index.values()] }
}
export async function commitGit(state: GitRepositoryState, message: string, author: GitAuthor, timestamp: number, mergeParent?: string): Promise<{
  state: GitRepositoryState; objects: GitObject[]
}> {
  const changes = gitChanges(state.head.files, state.index)
  if (!changes.length && !mergeParent) throw new Error('Stage changes before committing')
  const { tree, objects } = await gitTreeObjects(state.index)
  const commit: GitCommit = { tree, parents: [...new Set([...(state.head.commit ? [state.head.commit] : []), ...(mergeParent ? [mergeParent] : [])])], author, timestamp, message }
  const object = await gitObject('commit', gitCommitBytes(commit))
  const index = new Map(state.index.map((file) => [file.path, file]))
  const local: LocalGitCommit = { ...commit, oid: object.oid, parentTree: state.head.tree,
    changes: changes.map(({ path }) => index.get(path) ?? { path, sha: null }) }
  return { objects: [...objects, object], state: { ...state, revision: state.revision + 1,
    head: { commit: object.oid, tree, files: state.index }, commits: [...state.commits, local] } }
}
