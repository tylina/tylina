import type { GitHubRepositoryClient } from './github-client'
import { githubApiPath, parseGitHubLocation } from './github-location'
import { gitTreeObjects, requireObjectId, type GitCommit, type GitFile } from './objects'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'

export interface GitHistoryCommit extends GitCommit { oid: string }
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('GitHub returned invalid history data')
  return value as Record<string, unknown>
}
const string = (value: unknown): string => {
  if (typeof value !== 'string') throw new Error('GitHub returned invalid history text')
  return value
}
function commitMetadata(value: unknown, nested: boolean): GitHistoryCommit {
  const outer = record(value), commit = nested ? record(outer.commit) : outer
  const oid = string(outer.sha), tree = string(record(commit.tree).sha)
  requireObjectId(oid); requireObjectId(tree)
  if (!Array.isArray(outer.parents) || outer.parents.length > 64) throw new Error('GitHub returned invalid commit parents')
  const parents = outer.parents.map((parent) => { const oid = string(record(parent).sha); requireObjectId(oid); return oid })
  const author = record(commit.author), timestamp = Date.parse(string(author.date)) / 1000
  const message = string(commit.message)
  if (!Number.isSafeInteger(timestamp) || message.length > 1024 * 1024) throw new Error('GitHub returned invalid commit metadata')
  return { oid, tree, parents, message, timestamp, author: { name: string(author.name), email: string(author.email) } }
}

export async function githubHistory(client: GitHubRepositoryClient, url: string, commit: string, page: number, signal: AbortSignal) {
  requireObjectId(commit)
  if (!Number.isSafeInteger(page) || page < 1 || page > 10_000) throw new Error('Invalid history page')
  const query = new URLSearchParams({ sha: commit, per_page: '30', page: String(page) })
  const response = await client.http.json<unknown>(`${githubApiPath(parseGitHubLocation(url))}/commits?${query}`, signal)
  if (!Array.isArray(response) || response.length > 30) throw new Error('GitHub returned invalid commit history')
  const commits = response.map((entry) => commitMetadata(entry, true))
  return { commits, more: commits.length === 30 }
}

export async function githubReadCommit(client: GitHubRepositoryClient, url: string, oid: string, signal: AbortSignal) {
  requireObjectId(oid)
  const value = await client.http.json<unknown>(`${githubApiPath(parseGitHubLocation(url))}/git/commits/${oid}`, signal)
  const commit = commitMetadata(value, false)
  if (commit.oid !== oid) throw new Error('GitHub returned a different commit')
  return commit
}

/** Rebuild and hash-check a complete tree before caching any of its immutable objects. */
export async function githubReadTree(client: GitHubRepositoryClient, url: string, oid: string, signal: AbortSignal) {
  requireObjectId(oid)
  const value = record(await client.http.json<unknown>(`${githubApiPath(parseGitHubLocation(url))}/git/trees/${oid}?recursive=1`, signal))
  if (value.truncated !== false || !Array.isArray(value.tree) || value.tree.length > 16_384) throw new Error('This tree is too large to compare completely')
  const files: GitFile[] = []
  for (const item of value.tree) {
    const entry = record(item)
    if (entry.type === 'tree') continue
    if (entry.type !== 'blob' || (entry.mode !== '100644' && entry.mode !== '100755')) throw new Error('History for symlinks or submodules is not yet supported')
    const path = string(entry.path), sha = string(entry.sha)
    if (!isCanonicalVirtualWorkspaceRelativePath(path) || path.includes('\0')) throw new Error('GitHub returned an invalid tree path')
    requireObjectId(sha)
    files.push({ path, sha, mode: entry.mode })
  }
  const generated = await gitTreeObjects(files)
  if (generated.tree !== oid) throw new Error('The downloaded Git tree does not match its revision')
  return { files, objects: generated.objects }
}
