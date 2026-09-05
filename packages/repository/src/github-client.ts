import { GitHubHttp, type GitHubCredentials, boundedBytes } from './github-http'
import { parseGitHubLocation, githubApiPath, type GitHubLocation } from './github-location'
import { gitBlobId, requireObjectId } from './objects'
import { GitHubResponseError } from './github-http'
import type { RepositoryCheckout } from '@tylina/editor-host/workspace-address'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'

export interface GitHubRevision {
  location: GitHubLocation
  ref: string
  commit: string
  tree: string
  main?: string
}
export interface RepositoryLimits { files: number; fileBytes: number; totalBytes: number }

/** Fetch and bytes only: the same client can run in a browser, Node host or integration. */
export class GitHubRepositoryClient {
  readonly http: GitHubHttp
  private readonly request: typeof fetch
  constructor(request: typeof fetch = (...args) => fetch(...args), credentials: () => GitHubCredentials | null = () => null) {
    this.request = request
    this.http = new GitHubHttp(request, credentials)
  }

  async readBlob(location: GitHubLocation, sha: string, limit: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    requireObjectId(sha)
    const bytes = await this.http.bytes(`${githubApiPath(location)}/git/blobs/${sha}`, limit, signal)
    if (await gitBlobId(bytes) !== sha) throw new Error('The downloaded Git object does not match its revision')
    return bytes
  }

  async resolve(input: { url: string; ref?: string; main?: string }, signal: AbortSignal): Promise<GitHubRevision> {
    const location = parseGitHubLocation(input.url)
    const read = async (ref: string, main = input.main): Promise<GitHubRevision> => {
      const commit = await this.json<{ sha: string; commit: { tree: { sha: string } } }>(location, `commits/${encodeURIComponent(ref)}`, signal)
      requireObjectId(commit.sha); requireObjectId(commit.commit.tree.sha)
      return { location, ref, commit: commit.sha, tree: commit.commit.tree.sha, main }
    }
    if (input.ref) return read(input.ref)
    if (location.tail) {
      if (location.tail.length > 32) throw new Error('Use an explicit branch and main file for this GitHub URL')
      for (let count = location.tail.length - (location.kind === 'blob' ? 1 : 0); count >= 1; count--) {
        try { return await read(location.tail.slice(0, count).join('/'), input.main ?? (location.kind === 'blob' ? location.tail.slice(count).join('/') || undefined : undefined)) }
        catch (error) { if (!(error instanceof GitHubResponseError) || error.status !== 404) throw error }
      }
      throw new Error('No branch, tag or commit matches this GitHub URL')
    }
    const repo = await this.json<{ default_branch: string }>(location, '', signal)
    return read(repo.default_branch)
  }

  async checkout(revision: GitHubRevision, limits: RepositoryLimits, signal: AbortSignal,
    onProgress: (completed: number, total: number) => void = () => undefined
  ): Promise<{ checkout: RepositoryCheckout; files: { path: string; bytes: Uint8Array<ArrayBuffer> }[] }> {
    const response = await this.json<{ truncated: boolean; tree: { path: string; type: string; mode: string; sha: string; size?: number }[] }>(
      revision.location, `git/trees/${revision.tree}?recursive=1`, signal
    )
    if (response.truncated) throw new Error('This repository is too large to open completely in the browser')
    const entries = response.tree.filter((entry) => entry.type !== 'tree')
    if (entries.length > limits.files) throw new Error(`The repository exceeds ${limits.files} files`)
    let size = 0
    for (const entry of entries) {
      if (entry.type !== 'blob' || (entry.mode !== '100644' && entry.mode !== '100755')) {
        throw new Error(`This repository contains a symlink or submodule: ${entry.path}. Download a materialized folder to open it.`)
      }
      if (!isCanonicalVirtualWorkspaceRelativePath(entry.path) || entry.path.includes('\0')) throw new Error('The repository contains an invalid path')
      requireObjectId(entry.sha)
      if (!Number.isSafeInteger(entry.size) || entry.size! < 0 || entry.size! > limits.fileBytes) throw new Error(`The file is too large: ${entry.path}`)
      size += entry.size!
      if (size > limits.totalBytes) throw new Error('The repository exceeds the workspace size limit')
    }
    const checkout: RepositoryCheckout = { provider: 'github', url: revision.location.url, ref: revision.ref,
      commit: revision.commit, tree: revision.tree,
      files: entries.map(({ path, sha, mode }) => ({ path, sha, mode: mode as '100644' | '100755' })) }
    const files: { path: string; bytes: Uint8Array<ArrayBuffer> }[] = []
    let next = 0
    onProgress(0, entries.length)
    // Four bounded downloads overlap latency without retaining an unbounded number of responses.
    const downloads = new AbortController()
    const downloadSignal = AbortSignal.any([signal, downloads.signal])
    const jobs = Array.from({ length: Math.min(4, entries.length) }, async () => {
      while (next < entries.length) {
        downloadSignal.throwIfAborted()
        const entry = entries[next++]
        if (this.http.hasCredentials()) {
          const bytes = await this.readBlob(revision.location, entry.sha, entry.size!, downloadSignal)
          downloadSignal.throwIfAborted()
          files.push({ path: entry.path, bytes })
          onProgress(files.length, entries.length)
          continue
        }
        const path = [revision.location.owner, revision.location.name, revision.commit, ...entry.path.split('/')].map(encodeURIComponent).join('/')
        const response = await this.request(`https://raw.githubusercontent.com/${path}`, {
          credentials: 'omit', redirect: 'error', signal: AbortSignal.any([downloadSignal, AbortSignal.timeout(60_000)])
        })
        if (!response.ok) throw new GitHubResponseError(response.status, `Could not download ${entry.path} (${response.status})`)
        const bytes = await boundedBytes(response, entry.size!)
        if (await gitBlobId(bytes) !== entry.sha) throw new Error(`The downloaded file does not match its Git revision: ${entry.path}`)
        downloadSignal.throwIfAborted()
        files.push({ path: entry.path, bytes })
        onProgress(files.length, entries.length)
      }
    })
    try { await Promise.all(jobs) }
    catch (error) { downloads.abort(); await Promise.allSettled(jobs); throw error }
    return { checkout, files }
  }

  private json<T>(location: GitHubLocation, path: string, signal: AbortSignal): Promise<T> {
    return this.http.json(`${githubApiPath(location)}${path ? `/${path}` : ''}`, signal)
  }
}
