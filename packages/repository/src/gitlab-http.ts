import { boundedBytes } from './http-body'
import { gitlabApiPath, type GitLabLocation } from './gitlab-location'

export interface GitLabCredentials { origin: string; token: string; signal?: AbortSignal }
export class GitLabResponseError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

/** An instance credential never follows a repository URL or a redirect to another origin. */
export class GitLabHttp {
  constructor(private readonly request: typeof fetch = (...args) => fetch(...args),
    private readonly credentials: () => GitLabCredentials | null = () => null) {}

  async json<T>(location: GitLabLocation, path: string, signal: AbortSignal): Promise<T> {
    return JSON.parse(new TextDecoder().decode(await boundedBytes(await this.send(location, path, signal), 8 * 1024 * 1024))) as T
  }

  async bytes(location: GitLabLocation, path: string, limit: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    return boundedBytes(await this.send(location, path, signal), limit)
  }

  private async send(location: GitLabLocation, path: string, signal: AbortSignal): Promise<Response> {
    const url = new URL(`${gitlabApiPath(location)}${path ? `/${path}` : ''}`, location.origin)
    if (url.protocol !== 'https:' || url.origin !== location.origin || url.username || url.password) throw new Error('Invalid GitLab API endpoint')
    const account = this.credentials()
    const credentials = account?.origin === url.origin ? account : null
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (credentials) headers.Authorization = `Bearer ${credentials.token}`
    const scoped = AbortSignal.any([signal, AbortSignal.timeout(60_000), ...(credentials?.signal ? [credentials.signal] : [])])
    scoped.throwIfAborted()
    const response = await this.request(url.href, { headers, cache: 'no-store', credentials: 'omit', redirect: 'error', signal: scoped })
    if (!response.ok) {
      await response.body?.cancel()
      throw new GitLabResponseError(response.status, response.status === 401 ? 'GitLab authentication expired or the token is invalid. Connect again.'
        : response.status === 403 || response.status === 429 ? 'GitLab rate limit or permission denied. Check repository permissions or try again later.'
          : `GitLab request failed (${response.status})`)
    }
    return response
  }
}
