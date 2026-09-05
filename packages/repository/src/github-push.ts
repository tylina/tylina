import { githubApiPath, parseGitHubLocation } from './github-location'
import type { GitHubHttp } from './github-http'
import { gitObject, type GitObject } from './objects'
import type { GitRepositoryState } from './index-state'

/** Publish immutable objects first, then advance the branch without a force update. */
export async function pushGitHub(http: GitHubHttp, state: GitRepositoryState,
  readObject: (oid: string) => Promise<GitObject>, signal: AbortSignal): Promise<void> {
  const remote = state.remote
  if (!remote || !state.head.commit) throw new Error('This workspace has no GitHub branch to push to')
  if (!http.hasCredentials()) throw new Error('Connect GitHub before pushing')
  const base = githubApiPath(parseGitHubLocation(remote.url))
  const branch = encodeURIComponent(remote.ref)
  const current = await http.json<{ object: { sha: string }; ref: string }>(`${base}/git/ref/heads/${branch}`, signal)
  if (current.ref !== `refs/heads/${remote.ref}`) throw new Error('Select a branch before pushing')
  if (current.object.sha === state.head.commit) return // Retry after an acknowledged write whose response was lost.
  const acknowledged = state.commits.findIndex((commit) => commit.oid === current.object.sha)
  if (current.object.sha !== remote.commit && acknowledged === -1) {
    throw new Error('The remote branch has new commits. Your local commits are preserved. Fetch and review the remote changes before pushing.')
  }
  const uploaded = new Set<string>()
  for (const commit of state.commits.slice(acknowledged + 1)) {
    for (const file of commit.changes) {
      if (file.sha === null || uploaded.has(file.sha)) continue
      signal.throwIfAborted()
      const object = await readObject(file.sha)
      if (object.type !== 'blob' || (await gitObject('blob', object.bytes)).oid !== file.sha) throw new Error('The stored Git blob is damaged')
      const content = base64(object.bytes)
      const result = await http.json<{ sha: string }>(`${base}/git/blobs`, signal, { method: 'POST', body: { content, encoding: 'base64' } })
      if (result.sha !== file.sha) throw new Error('GitHub returned a different blob identity')
      uploaded.add(file.sha)
    }
    if (commit.changes.length) {
      const tree = await http.json<{ sha: string }>(`${base}/git/trees`, signal, { method: 'POST', body: { base_tree: commit.parentTree,
        tree: commit.changes.map((file) => ({ path: file.path, mode: file.sha === null ? '100644' : file.mode, type: 'blob', sha: file.sha })) } })
      if (tree.sha !== commit.tree) throw new Error('GitHub returned a different tree identity')
    } else if (commit.tree !== commit.parentTree) throw new Error('The stored Git tree does not match its changes')
    const identity = { ...commit.author, date: new Date(commit.timestamp * 1000).toISOString() }
    const result = await http.json<{ sha: string }>(`${base}/git/commits`, signal, { method: 'POST', body: {
      message: commit.message.endsWith('\n') ? commit.message : `${commit.message}\n`, tree: commit.tree, parents: commit.parents,
      author: identity, committer: identity
    } })
    if (result.sha !== commit.oid) throw new Error('GitHub returned a different commit identity; the remote branch was not changed')
  }
  signal.throwIfAborted()
  await http.json(`${base}/git/refs/heads/${branch}`, signal, { method: 'PATCH', body: { sha: state.head.commit, force: false } })
}
function base64(bytes: Uint8Array): string {
  const chunks: string[] = []
  for (let offset = 0; offset < bytes.length; offset += 0x8000) chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)))
  return btoa(chunks.join(''))
}
