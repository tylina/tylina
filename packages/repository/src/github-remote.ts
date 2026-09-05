import { GitHubResponseError } from './github-http'
import type { GitHubRepositoryClient, GitHubRevision } from './github-client'
import { githubApiPath, parseGitHubLocation } from './github-location'
import { requireObjectId } from './objects'
import type { GitRepositoryState } from './index-state'

export async function githubBranches(client: GitHubRepositoryClient, url: string, page: number, signal: AbortSignal) {
  if (!Number.isSafeInteger(page) || page < 1) throw new Error('Invalid branch page')
  const list = await client.http.json<{ name: string }[]>(`${githubApiPath(parseGitHubLocation(url))}/branches?per_page=100&page=${page}`, signal)
  if (!Array.isArray(list) || list.some((branch) => typeof branch.name !== 'string')) throw new Error('GitHub returned an invalid branch list')
  return { names: list.map(({ name }) => name), more: list.length === 100 }
}

/** Local unpublished descendants cannot be merge bases on the server. Find the latest known ancestor first. */
export async function compareGitHubHead(client: GitHubRepositoryClient, state: GitRepositoryState, incoming: GitHubRevision, signal: AbortSignal) {
  if (!state.remote || !state.head.commit) throw new Error('The GitHub working copy is not initialized')
  const api = githubApiPath(incoming.location)
  const compare = async (base: string) => {
    const result = await client.http.json<{ status: string; merge_base_commit: { sha: string } }>(
      `${api}/compare/${encodeURIComponent(base)}...${incoming.commit}?per_page=1`, signal)
    requireObjectId(result.merge_base_commit.sha)
    if (!['ahead', 'behind', 'identical', 'diverged'].includes(result.status)) throw new Error('GitHub returned an invalid comparison')
    return { status: result.status, base: result.merge_base_commit.sha, comparedHead: base === state.head.commit }
  }
  try { return await compare(state.head.commit) }
  catch (error) { if (!(error instanceof GitHubResponseError) || error.status !== 404) throw error }
  let low = 0, high = state.commits.length - 1, known = state.remote.commit
  while (low <= high) {
    const middle = Math.floor((low + high) / 2), oid = state.commits[middle].oid
    try {
      await client.resolve({ url: state.remote.url, ref: oid }, signal)
      known = oid; low = middle + 1
    } catch (error) {
      if (!(error instanceof GitHubResponseError) || error.status !== 404) throw error
      high = middle - 1
    }
  }
  return compare(known)
}
