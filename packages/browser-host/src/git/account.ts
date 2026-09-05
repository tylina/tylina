import { GitHubHttp, type GitHubCredentials } from '@tylina/repository'

/** Credentials stay in this tab's session storage, outside workspace exports, URLs and Git history. */
export function createGitHubAccount(storageName: string, changed: () => void) {
  const key = `${storageName}:github-account`
  let credential: { token: string; login: string; id: number; name: string } | null = null
  let scope = new AbortController()
  let pending: AbortController | null = null
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (saved && typeof saved.token === 'string' && typeof saved.login === 'string' &&
      typeof saved.name === 'string' && Number.isSafeInteger(saved.id)) credential = saved
  } catch { /* Storage may be disabled. This connection can still live in memory. */ }
  const credentials = (): GitHubCredentials | null => credential ? { token: credential.token, signal: scope.signal } : null
  const disconnect = () => {
    pending?.abort(); pending = null
    scope.abort(); scope = new AbortController(); credential = null
    try { sessionStorage.removeItem(key) } catch { /* No persistent credential was available. */ }
    changed()
  }
  return { credentials,
    author: () => credential ? { name: credential.name || credential.login, email: `${credential.id}+${credential.login}@users.noreply.github.com` } : null,
    api: {
      current: () => credential ? { login: credential.login } : null,
      async connect(value: string) {
        pending?.abort()
        const attempt = new AbortController(); pending = attempt
        const token = value.trim()
        try {
          if (!token || token.includes('\n') || token.includes('\r')) throw new Error('Enter a GitHub personal access token')
          const http = new GitHubHttp(undefined, () => ({ token }))
          const user = await http.json<{ login: string; id: number; name: string | null }>('/user', attempt.signal)
          attempt.signal.throwIfAborted()
          if (!user.login || !Number.isSafeInteger(user.id)) throw new Error('GitHub did not return an account')
          scope.abort(); scope = new AbortController()
          credential = { token, login: user.login, id: user.id, name: user.name ?? user.login }
          try { sessionStorage.setItem(key, JSON.stringify(credential)) } catch { /* Use memory when storage is disabled. */ }
          changed()
        } finally { if (pending === attempt) pending = null }
      }, disconnect
    },
    cancel() { pending?.abort() },
    dispose() { pending?.abort(); scope.abort(); credential = null }
  }
}
