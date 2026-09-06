import type { GitLabRepositoryClient } from './gitlab-client'
import { parseGitLabLocation } from './gitlab-location'
import type { GitHistoryCommit } from './github-history'
import { requireObjectId } from './objects'

export type GitLabCommit = Omit<GitHistoryCommit, 'tree'>
function metadata(value: unknown): GitLabCommit {
  if (!value || typeof value !== 'object') throw new Error('GitLab returned invalid commit metadata')
  const commit = value as Record<string, unknown>
  for (const key of ['id', 'message', 'author_name', 'author_email', 'authored_date']) {
    if (typeof commit[key] !== 'string' || commit[key].length > 1024 * 1024) throw new Error('GitLab returned invalid commit text')
  }
  const oid = commit.id as string
  requireObjectId(oid)
  if (!Array.isArray(commit.parent_ids) || commit.parent_ids.length > 64) throw new Error('GitLab returned invalid commit parents')
  commit.parent_ids.forEach(requireObjectId)
  const timestamp = Date.parse(commit.authored_date as string) / 1000
  if (!Number.isSafeInteger(timestamp)) throw new Error('GitLab returned an invalid commit date')
  return { oid, parents: commit.parent_ids, timestamp, message: commit.message as string,
    author: { name: commit.author_name as string, email: commit.author_email as string } }
}
function requirePage(page: number) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 10_000) throw new Error('Invalid repository page')
}

/** Listing history never downloads trees. Full immutable trees are fetched only for selected commits. */
export async function gitlabHistory(client: GitLabRepositoryClient, url: string, commit: string, page: number, signal: AbortSignal) {
  requireObjectId(commit); requirePage(page)
  const query = new URLSearchParams({ ref_name: commit, per_page: '30', page: String(page) })
  const value = await client.http.json<unknown>(parseGitLabLocation(url), `repository/commits?${query}`, signal)
  if (!Array.isArray(value) || value.length > 30) throw new Error('GitLab returned invalid commit history')
  return { commits: value.map(metadata), more: value.length === 30 }
}

export async function gitlabReadCommit(client: GitLabRepositoryClient, url: string, oid: string, signal: AbortSignal) {
  requireObjectId(oid)
  const location = parseGitLabLocation(url)
  const commit = metadata(await client.http.json(location, `repository/commits/${oid}`, signal))
  if (commit.oid !== oid) throw new Error('GitLab returned a different commit')
  const result = await client.readTree({ location, ref: oid, commit: oid }, { files: 16_384, fileBytes: 0, totalBytes: 0 }, signal)
  return { commit: { ...commit, tree: result.tree }, objects: result.objects }
}

export async function gitlabBranches(client: GitLabRepositoryClient, url: string, page: number, signal: AbortSignal) {
  requirePage(page)
  const query = new URLSearchParams({ per_page: '100', page: String(page) })
  const value = await client.http.json<unknown>(parseGitLabLocation(url), `repository/branches?${query}`, signal)
  if (!Array.isArray(value) || value.length > 100 || value.some((branch) => !branch || typeof branch.name !== 'string')) throw new Error('GitLab returned an invalid branch list')
  return { names: value.map((branch) => branch.name as string), more: value.length === 100 }
}
