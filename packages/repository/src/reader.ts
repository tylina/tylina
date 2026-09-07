import type { RepositoryCheckout, RepositoryProvider } from '@tylina/editor-host/workspace-address'
import type { RepositoryLimits } from './checkout'
import { GitHubRepositoryClient, type GitHubRevision } from './github-client'
import { GitLabRepositoryClient, type GitLabRevision } from './gitlab-client'
import { parseRepositoryLocation } from './location'
import { parseGitHubLocation } from './github-location'
import { parseGitLabLocation } from './gitlab-location'
import { githubBranches } from './github-remote'
import { gitlabBranches } from './gitlab-history'

type ResolvedRepository = { provider: 'github'; revision: GitHubRevision } | { provider: 'gitlab'; revision: GitLabRevision }

/** Shared read boundary. Provider-specific authentication and mutation protocols remain independent. */
export class RepositoryReader {
  constructor(readonly github = new GitHubRepositoryClient(), readonly gitlab = new GitLabRepositoryClient()) {}

  async resolve(input: { url: string; provider?: RepositoryProvider; ref?: string; main?: string }, signal: AbortSignal): Promise<ResolvedRepository> {
    const { provider } = parseRepositoryLocation(input.url, input.provider)
    return provider === 'github' ? { provider, revision: await this.github.resolve(input, signal) }
      : { provider, revision: await this.gitlab.resolve(input, signal) }
  }

  checkout(resolved: ResolvedRepository, limits: RepositoryLimits, signal: AbortSignal, progress?: (completed: number, total: number) => void) {
    return resolved.provider === 'github' ? this.github.checkout(resolved.revision, limits, signal, progress)
      : this.gitlab.checkout(resolved.revision, limits, signal, progress)
  }

  readFile(remote: RepositoryCheckout, path: string, signal: AbortSignal) {
    const entry = remote.files.find((file) => file.path === path)
    if (!entry) throw new Error('The file is not part of this repository snapshot')
    return remote.provider === 'github' ? this.github.readFile(remote, path, signal)
      : this.gitlab.readBlob(parseGitLabLocation(remote.url), entry.sha, 64 * 1024 * 1024, signal)
  }

  readBlob(remote: RepositoryCheckout, oid: string, limit: number, signal: AbortSignal) {
    return remote.provider === 'github' ? this.github.readBlob(parseGitHubLocation(remote.url), oid, limit, signal)
      : this.gitlab.readBlob(parseGitLabLocation(remote.url), oid, limit, signal)
  }

  branches(remote: RepositoryCheckout, page: number, signal: AbortSignal) {
    return remote.provider === 'github' ? githubBranches(this.github, remote.url, page, signal)
      : gitlabBranches(this.gitlab, remote.url, page, signal)
  }
}
