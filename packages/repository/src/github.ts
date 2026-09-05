import type { RepositoryCheckout } from '@tylina/editor-host/workspace-address'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'

export interface GitHubLocation {
  owner: string
  name: string
  url: string
  /** GitHub blob URLs do not delimit branch names containing slashes. Resolve against Git first. */
  tail?: string[]
  kind?: 'blob' | 'tree'
}
export interface GitHubRevision {
  location: GitHubLocation
  ref: string
  commit: string
  tree: string
  main?: string
}
export interface RepositoryLimits { files: number; fileBytes: number; totalBytes: number }

export function parseGitHubLocation(input: string): GitHubLocation {
  const url = new URL(input)
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username || url.password) {
    throw new Error('Use an HTTPS github.com repository or file URL')
  }
  const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const [owner, repository, kind, ...tail] = segments
  const name = repository?.endsWith('.git') ? repository.slice(0, -4) : repository
  for (const value of [owner, name, ...tail]) {
    if (!value || !isCanonicalVirtualWorkspaceRelativePath(value) || value.includes('\0')) throw new Error('Invalid GitHub path')
  }
  if (owner.includes('/') || name.includes('/') || (kind && kind !== 'blob' && kind !== 'tree')) throw new Error('Use a GitHub repository, tree or blob URL')
  if (kind && !tail.length) throw new Error('The GitHub URL is missing its branch')
  return { owner, name, url: `https://github.com/${encodeURIComponent(owner.toLowerCase())}/${encodeURIComponent(name.toLowerCase())}`,
    tail: kind ? tail : undefined, kind: kind as 'blob' | 'tree' | undefined }
}

export class GitHubResponseError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

/** Fetch and bytes only: the same client can run in a browser, Node host or integration. */
export class GitHubRepositoryClient {
  constructor(private readonly request: typeof fetch = (...args) => fetch(...args)) {}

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

  private async json<T>(location: GitHubLocation, path: string, signal: AbortSignal): Promise<T> {
    const url = `https://api.github.com/repos/${encodeURIComponent(location.owner)}/${encodeURIComponent(location.name)}${path ? `/${path}` : ''}`
    const response = await this.request(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' } })
    if (!response.ok) {
      await response.body?.cancel()
      throw new GitHubResponseError(response.status, response.status === 403 || response.status === 429
        ? 'GitHub rate limit or permission denied. Try again later.' : `GitHub request failed (${response.status})`)
    }
    return JSON.parse(new TextDecoder().decode(await boundedBytes(response, 8 * 1024 * 1024))) as T
  }
}

async function boundedBytes(response: Response, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.body) throw new Error('Empty download response')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.length
      if (length > limit) throw new Error('The download exceeds its declared size')
      chunks.push(value)
    }
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock() }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  return bytes
}

export async function gitBlobId(bytes: Uint8Array): Promise<string> {
  const header = new TextEncoder().encode(`blob ${bytes.length}\0`)
  const object = new Uint8Array(header.length + bytes.length)
  object.set(header); object.set(bytes, header.length)
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', object)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function requireObjectId(value: string) {
  if (typeof value !== 'string' || value.length !== 40 || Array.from(value).some((character) => !'0123456789abcdef'.includes(character))) {
    throw new Error('GitHub returned an invalid Git object ID')
  }
}
