import { z } from 'zod'
import type { AgentModelConnection, AgentModelConnectionInput, AgentModelConnectionsApi } from '@tylina/editor-host/agent-models'
import { createEvent } from '../events'
import { createModelHttp, normalizeModelBaseUrl } from '@tylina/agent-harness/http'

const metadata = z.object({ id: z.uuid(), name: z.string().trim().min(1).max(80), baseUrl: z.string().max(2048),
  model: z.string().trim().min(1).max(256), images: z.boolean(), thinking: z.enum(['default', 'enabled', 'disabled']),
  apiProtocol: z.enum(['chat-completions', 'responses']).optional(),
  reasoningApi: z.enum(['auto', 'none', 'effort', 'thinking-effort', 'nested']).optional(),
  reasoningLevels: z.array(z.string().trim().min(1).max(64)).max(32).optional(),
  keyStorage: z.enum(['tab', 'browser']), archived: z.boolean().default(false) })
type Metadata = z.infer<typeof metadata>
// The generation and its key must share a single storage record. A prefix
// containing a newline cannot collide with any valid legacy plaintext key.
const credentialPrefix = 'TYLINA-CREDENTIAL-1:\n'
const credentialSchema = z.object({ apiKey: z.string().max(8192), credentialGeneration: z.uuid() })
type Credential = { apiKey: string; credentialGeneration?: string }

function decodeCredential(value: string | null): Credential | null {
  if (value === null) return null
  if (!value.startsWith(credentialPrefix)) return { apiKey: value }
  try {
    return credentialSchema.parse(JSON.parse(value.slice(credentialPrefix.length)))
  } catch { return null }
}

function validateKey(value: string): string {
  const key = value.trim()
  if (!key || key.length > 8192 || key.includes('\r') || key.includes('\n')) throw new Error('Enter a valid API key')
  return key
}

/** Account storage is separate from workspace data and session transcripts. */
export function createAgentConnections(storageName: string, http: Pick<ReturnType<typeof createModelHttp>, 'models' | 'complete'> = createModelHttp()) {
  const configKey = `${storageName}:agent-connections`, secretPrefix = `${storageName}:agent-key:`
  const scopes = new Map<string, AbortController>(), changed = createEvent()
  const lifetime = new AbortController()
  let disposed = false
  const read = (): Metadata[] => {
    if (disposed) throw new Error('The model connections were closed')
    const json = localStorage.getItem(configKey)
    if (json === null) return []
    if (json.length > 128 * 1024) throw new Error('The model connection settings exceed their size limit')
    try {
      const entries = z.array(metadata).max(128).parse(JSON.parse(json))
      if (new Set(entries.map((entry) => entry.id)).size !== entries.length) throw new Error('Repeated connection')
      return entries.map((entry) => ({ ...entry, baseUrl: normalizeModelBaseUrl(entry.baseUrl) }))
    } catch { throw new Error('The saved model connection settings are invalid') }
  }
  const requireEntry = (id: string) => {
    const entry = read().find((entry) => entry.id === id)
    if (!entry) throw new Error('This model connection no longer exists')
    return entry
  }
  const storage = (entry: Metadata) => entry.keyStorage === 'tab' ? sessionStorage : localStorage
  const credentialFor = (entry: Metadata) => entry.archived ? null : decodeCredential(storage(entry).getItem(secretPrefix + entry.id))
  const summary = (entry: Metadata): AgentModelConnection => ({ ...entry, hasKey: Boolean(credentialFor(entry)?.apiKey) })
  const invalidate = (id?: string) => {
    if (id) { scopes.get(id)?.abort(); scopes.delete(id) }
    else { scopes.forEach((scope) => scope.abort()); scopes.clear() }
    changed.emit()
  }
  const scopeFor = (id: string) => {
    let scope = scopes.get(id)
    if (!scope) { scope = new AbortController(); scopes.set(id, scope) }
    return scope.signal
  }
  const secretFor = (input: { id?: string; baseUrl: string; apiKey?: string }): Credential & { baseUrl: string } => {
    const baseUrl = normalizeModelBaseUrl(input.baseUrl)
    if (input.apiKey !== undefined) return { baseUrl, apiKey: validateKey(input.apiKey) }
    const entry = input.id ? requireEntry(input.id) : null
    if (!entry || entry.baseUrl !== baseUrl) throw new Error('Enter a key for this API base URL')
    const credential = credentialFor(entry)
    return { baseUrl, apiKey: validateKey(credential?.apiKey ?? ''), credentialGeneration: credential?.credentialGeneration }
  }
  const onStorage = (event: StorageEvent) => {
    // Another tab cannot directly clear this tab's sessionStorage. Use the event's
    // exact snapshot, including when a later event has already restored the connection.
    if (event.key === configKey && event.newValue) {
      try {
        for (const entry of z.array(metadata).max(128).parse(JSON.parse(event.newValue))) {
          if (entry.archived) sessionStorage.removeItem(secretPrefix + entry.id)
        }
      } catch { /* Invalid metadata is reported by read(); no credential is exposed. */ }
    }
    if (event.key === null || event.key === configKey || event.key.startsWith(secretPrefix)) invalidate()
  }
  window.addEventListener('storage', onStorage)
  const api: AgentModelConnectionsApi = {
    async list() { return read().map(summary) },
    async save(input: AgentModelConnectionInput) {
      const entries = read(), id = input.id ?? crypto.randomUUID()
      const previous = input.id ? requireEntry(input.id) : null
      const parsed = metadata.safeParse({ ...input, id, archived: false, baseUrl: normalizeModelBaseUrl(input.baseUrl) })
      if (!parsed.success) throw new Error('Enter a name, API base URL, model and key storage preference')
      const entry = parsed.data
      if ((!previous || previous.archived) && entries.filter((entry) => !entry.archived).length >= 32) throw new Error('Remove a model connection before adding another')
      if (!previous && entries.length >= 128) throw new Error('Restore an existing connection instead of creating another')
      const connection = secretFor({ id: input.id ?? undefined, baseUrl: entry.baseUrl, apiKey: input.apiKey })
      // Never silently claim a key was remembered if browser storage refused the write.
      const destination = storage(entry), key = secretPrefix + id, oldSecret = destination.getItem(key)
      const previousCredential = previous ? credentialFor(previous) : null
      const credentialGeneration = previous?.baseUrl === entry.baseUrl && previousCredential?.apiKey === connection.apiKey
        ? previousCredential.credentialGeneration ?? crypto.randomUUID() : crypto.randomUUID()
      destination.setItem(key, entry.apiProtocol === 'responses' || previousCredential?.credentialGeneration
        ? credentialPrefix + JSON.stringify({ apiKey: connection.apiKey, credentialGeneration })
        : connection.apiKey)
      try { localStorage.setItem(configKey, JSON.stringify([...entries.filter((value) => value.id !== id), entry])) }
      catch (error) { if (oldSecret === null) destination.removeItem(key); else destination.setItem(key, oldSecret); throw error }
      try { if (previous && previous.keyStorage !== entry.keyStorage) storage(previous).removeItem(key) }
      finally { invalidate(id) }
      return summary(entry)
    },
    async forgetKey(id) {
      requireEntry(id)
      try { sessionStorage.removeItem(secretPrefix + id); localStorage.removeItem(secretPrefix + id) }
      finally { invalidate(id) }
    },
    async remove(id) {
      const entries = read()
      try {
        sessionStorage.removeItem(secretPrefix + id); localStorage.removeItem(secretPrefix + id)
        requireEntry(id)
        localStorage.setItem(configKey, JSON.stringify(entries.map((entry) => entry.id === id ? { ...entry, archived: true } : entry)))
      } finally { invalidate(id) }
    },
    async models(input, signal) {
      lifetime.signal.throwIfAborted()
      return http.models(secretFor(input), AbortSignal.any([lifetime.signal, ...(input.id ? [scopeFor(input.id)] : []), ...(signal ? [signal] : [])]))
    },
    onChanged: changed.subscribe
  }
  return { api,
    connection(id: string) {
      const entry = requireEntry(id)
      if (entry.archived) throw new Error('This model connection was removed. Restore it in Settings to continue.')
      const connection = secretFor({ id, baseUrl: entry.baseUrl })
      if (entry.apiProtocol === 'responses' && !connection.credentialGeneration) {
        // A legacy key can be upgraded only in its effective storage. Do not
        // label another tab's credential with this tab's metadata or identity.
        connection.credentialGeneration = crypto.randomUUID()
        storage(entry).setItem(secretPrefix + entry.id, credentialPrefix + JSON.stringify({
          apiKey: connection.apiKey, credentialGeneration: connection.credentialGeneration
        }))
      }
      return { ...summary(entry), ...connection, signal: scopeFor(id) }
    },
    dispose() { disposed = true; lifetime.abort(); scopes.forEach((scope) => scope.abort()); scopes.clear(); changed.clear(); window.removeEventListener('storage', onStorage) }
  }
}
