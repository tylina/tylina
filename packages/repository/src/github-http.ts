export interface GitHubCredentials { token: string; signal?: AbortSignal }

export class GitHubResponseError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

/** Authentication is restricted to the GitHub API; redirects never carry it to another host. */
export class GitHubHttp {
  constructor(private readonly request: typeof fetch = (...args) => fetch(...args),
    private readonly credentials: () => GitHubCredentials | null = () => null) {}

  hasCredentials(): boolean { return this.credentials() !== null }

  async json<T>(path: string, signal: AbortSignal, options: { method?: 'POST' | 'PATCH'; body?: unknown } = {}): Promise<T> {
    const response = await this.send(path, signal, { ...options, accept: 'application/vnd.github+json' })
    return JSON.parse(new TextDecoder().decode(await boundedBytes(response, 8 * 1024 * 1024))) as T
  }

  async bytes(path: string, limit: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    return boundedBytes(await this.send(path, signal, { accept: 'application/vnd.github.raw+json' }), limit)
  }

  private async send(path: string, signal: AbortSignal, options: { method?: 'POST' | 'PATCH'; body?: unknown; accept: string }): Promise<Response> {
    const url = new URL(path, 'https://api.github.com')
    if (url.origin !== 'https://api.github.com' || url.username || url.password) throw new Error('Invalid GitHub API endpoint')
    const credentials = this.credentials()
    const signals = [signal, AbortSignal.timeout(60_000), ...(credentials?.signal ? [credentials.signal] : [])]
    const headers: Record<string, string> = { Accept: options.accept, 'X-GitHub-Api-Version': '2026-03-10' }
    if (credentials) headers.Authorization = `Bearer ${credentials.token}`
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    const response = await this.request(url.href, { method: options.method, headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      // GitHub can mark ref and account responses cacheable. Their freshness is
      // part of the sync boundary; verified immutable objects have their own cache.
      cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.any(signals) })
    if (!response.ok) {
      await response.body?.cancel()
      throw new GitHubResponseError(response.status, response.status === 401 ? 'GitHub authentication expired or the token is invalid. Connect again.'
        : response.status === 403 || response.status === 429 ? 'GitHub rate limit or permission denied. Check repository permissions or try again later.'
          : `GitHub request failed (${response.status})`)
    }
    return response
  }
}

export async function boundedBytes(response: Response, limit: number): Promise<Uint8Array<ArrayBuffer>> {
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
