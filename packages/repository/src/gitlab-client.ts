import type { RepositoryCheckout } from '@tylina/editor-host/workspace-address'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import { parseGitLabLocation, type GitLabLocation } from './gitlab-location'
import { GitLabHttp, GitLabResponseError, type GitLabCredentials } from './gitlab-http'
import { gitBlobId, gitTreeObjects, requireObjectId, type GitFile } from './objects'
import { initialRepositoryFiles, repositoryDirectory, type RepositoryLimits } from './checkout'
import { readGitTree } from './object-read'

export interface GitLabRevision {
  location: GitLabLocation
  ref: string
  commit: string
  main?: string
  directory?: string
}
interface TreeEntry { id: string; path: string; type: string; mode: string }

/** GitLab REST downloads pinned Git objects. No proxy, shell or canonical workspace state lives here.
 * API contract: https://docs.gitlab.com/api/repositories/ and https://docs.gitlab.com/api/commits/
 */
export class GitLabRepositoryClient {
  readonly http: GitLabHttp
  constructor(request: typeof fetch = (...args) => fetch(...args), credentials: () => GitLabCredentials | null = () => null) {
    this.http = new GitLabHttp(request, credentials)
  }

  async resolve(input: { url: string; ref?: string; main?: string }, signal: AbortSignal): Promise<GitLabRevision> {
    const location = parseGitLabLocation(input.url)
    const read = async (ref: string, main = input.main): Promise<GitLabRevision> => {
      if (!ref || ref.length > 1024 || ref.includes('\0')) throw new Error('Invalid GitLab ref')
      const commit = await this.http.json<{ id: string }>(location, `repository/commits/${encodeURIComponent(ref)}`, signal)
      requireObjectId(commit.id)
      return { location, ref, commit: commit.id, main }
    }
    if (input.ref) return read(input.ref)
    if (location.tail) {
      if (location.tail.length > 32) throw new Error('Use an explicit branch and main file for this GitLab URL')
      for (let count = location.tail.length - (location.kind === 'blob' ? 1 : 0); count >= 1; count--) {
        try {
          const directory = location.kind === 'tree' || new URL(input.url).pathname.endsWith('/')
          const rest = location.tail.slice(count).join('/') || undefined
          const resolved = await read(location.tail.slice(0, count).join('/'), input.main ?? (!directory ? rest : undefined))
          return { ...resolved, directory: directory ? rest : undefined }
        }
        catch (error) { if (!(error instanceof GitLabResponseError) || error.status !== 404) throw error }
      }
      throw new Error('No branch, tag or commit matches this GitLab URL')
    }
    const project = await this.http.json<{ default_branch: string | null }>(location, '', signal)
    if (!project.default_branch) throw new Error('This GitLab repository has no default branch')
    return read(project.default_branch)
  }

  async readBlob(location: GitLabLocation, sha: string, limit: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    requireObjectId(sha)
    const bytes = await this.http.bytes(location, `repository/blobs/${sha}/raw`, limit, signal)
    if (await gitBlobId(bytes) !== sha) throw new Error('The downloaded Git object does not match its revision')
    return bytes
  }

  async readTree(revision: GitLabRevision, limits: RepositoryLimits, signal: AbortSignal) {
    requireObjectId(revision.commit)
    const directory = repositoryDirectory(limits.directory)
    const prefix = directory ? `${directory}/` : ''
    const lightweight = Boolean(directory || limits.dependenciesOnly)
    const entries: TreeEntry[] = [], files: GitFile[] = [], seen = new Set<string>()
    // Use numbered pages instead of following server-provided URLs. Pagination headers need not be exposed by CORS.
    for (let page = 1; ; page++) {
      const query = new URLSearchParams({ ref: revision.commit, recursive: 'true', per_page: '100', page: String(page) })
      if (directory) query.set('path', directory)
      const batch = await this.http.json<TreeEntry[]>(revision.location, `repository/tree?${query}`, signal)
      if (!Array.isArray(batch) || batch.length > 100) throw new Error('GitLab returned an invalid repository tree')
      for (const remoteEntry of batch) {
        if (prefix && !remoteEntry.path.startsWith(prefix)) throw new Error('GitLab returned a path outside the workspace directory')
        const entry = { ...remoteEntry, path: remoteEntry.path.slice(prefix.length) }
        if (!entry || typeof entry.path !== 'string' || !isCanonicalVirtualWorkspaceRelativePath(entry.path) || entry.path.includes('\0') || seen.has(entry.path)) {
          throw new Error('GitLab returned an invalid or duplicate tree path')
        }
        if (entry.path.split('/').length > 65) throw new Error('The repository directory depth exceeds the workspace limit')
        requireObjectId(entry.id)
        seen.add(entry.path); entries.push(entry)
        if (entries.length > 16_384) throw new Error('The repository tree exceeds the workspace size limit')
        if (entry.type === 'tree' && entry.mode === '040000') continue
        if (entry.type !== 'blob' || (entry.mode !== '100644' && entry.mode !== '100755')) {
          if (lightweight && limits.dependenciesOnly) continue
          throw new Error(`This repository contains a symlink or submodule: ${entry.path}. Download a materialized folder to open it.`)
        }
        files.push({ path: entry.path, sha: entry.id, mode: entry.mode })
        if (files.length > (limits.dependenciesOnly ? 16_384 : limits.files)) throw new Error(`The repository exceeds ${limits.files} files`)
      }
      if (batch.length < 100) break
    }
    const generated = await gitTreeObjects(files)
    // GitLab's commit JSON omits the root tree ID. Reconstruct it from pinned entries,
    // then verify every directory at its exact path, including completeness of the directory listing.
    const objects = new Map(generated.objects.map((object) => [object.oid, object]))
    const directories = new Map(entries.filter((entry) => entry.type === 'tree').map((entry) => [entry.path, entry.id]))
    const visit = (oid: string, prefix: string, depth: number) => {
      if (depth > 64) throw new Error('The repository directory depth exceeds the workspace limit')
      for (const entry of readGitTree(objects.get(oid)!.bytes)) {
        if (entry.mode !== '40000') continue
        const path = prefix + entry.name
        if (directories.get(path) !== entry.oid) throw new Error('The downloaded Git tree does not match its revision')
        directories.delete(path)
        visit(entry.oid, path + '/', depth + 1)
      }
    }
    if (!lightweight) visit(generated.tree, '', 0)
    if (!lightweight && directories.size) throw new Error('The downloaded Git tree does not match its revision')
    return { files, ...generated }
  }

  async checkout(revision: GitLabRevision, limits: RepositoryLimits, signal: AbortSignal,
    onProgress: (completed: number, total: number) => void = () => undefined
  ): Promise<{ checkout: RepositoryCheckout; files: { path: string; bytes: Uint8Array<ArrayBuffer> }[] }> {
    for (const limit of [limits.files, limits.fileBytes, limits.totalBytes]) {
      if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('Invalid repository size limit')
    }
    const tree = await this.readTree(revision, limits, signal)
    const entries = initialRepositoryFiles(tree.files, limits)
    const files: { path: string; bytes: Uint8Array<ArrayBuffer> }[] = []
    let next = 0, size = 0
    const downloads = new AbortController(), scoped = AbortSignal.any([signal, downloads.signal])
    onProgress(0, entries.length)
    const jobs = Array.from({ length: Math.min(4, entries.length) }, async () => {
      while (next < entries.length) {
        scoped.throwIfAborted()
        const entry = entries[next++]
        const bytes = await this.readBlob(revision.location, entry.sha, Math.min(limits.fileBytes, limits.totalBytes - size), scoped)
        scoped.throwIfAborted()
        size += bytes.length
        if (size > limits.totalBytes) throw new Error('The repository exceeds the workspace size limit')
        files.push({ path: entry.path, bytes }); onProgress(files.length, entries.length)
      }
    })
    try { await Promise.all(jobs) }
    catch (error) { downloads.abort(); await Promise.allSettled(jobs); throw error }
    signal.throwIfAborted()
    return { checkout: { provider: 'gitlab', url: revision.location.url, ref: revision.ref, commit: revision.commit,
      tree: tree.tree, files: tree.files, directory: limits.directory || undefined, dependenciesOnly: limits.dependenciesOnly,
      ...(limits.directory || limits.dependenciesOnly ? { materialized: files.map((file) => file.path) } : {}) }, files }
  }
}
