import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { modelConnectionMetadata, validateModelKey } from '@tylina/agent-harness/connections'
import { createModelHttp, normalizeModelBaseUrl } from '@tylina/agent-harness/http'
import type { AgentModelConnectionsApi, AgentModelConnectionInput, AgentModelConnection } from '@tylina/editor-host/agent-models'
import { writeAtomicTextFile } from '../workspace-persistence/atomic-file'

const metadata = modelConnectionMetadata.extend({ keyStorage: z.enum(['session', 'device']) })
const credential = z.object({ apiKey: z.string().max(8192), credentialGeneration: z.uuid() })
const storedConnection = metadata.extend({ encryptedCredential: z.string().max(64 * 1024).optional() })
const storedFile = z.object({ version: z.literal(1), connections: z.array(storedConnection).max(128) })
type Credential = z.infer<typeof credential>
type StoredConnection = z.infer<typeof storedConnection>

export interface ModelCredentialEncryption {
  available(): boolean
  encrypt(value: string): Buffer
  decrypt(value: Buffer): string
}

/** Main owns credentials, their endpoint identity and cancellation scopes. */
export function createDesktopModelConnections({
  filePath, encryption, http = createModelHttp()
}: {
  filePath: string
  encryption: ModelCredentialEncryption
  http?: Pick<ReturnType<typeof createModelHttp>, 'catalog' | 'models' | 'complete'>
}) {
  let tail = Promise.resolve()
  const ephemeral = new Map<string, Credential>()
  const scopes = new Map<string, AbortController>()
  const listeners = new Set<() => void>()
  let disposed = false
  const lifetime = new AbortController()
  const assertOpen = () => { if (disposed) throw new Error('The model connections were closed') }
  const read = async (): Promise<StoredConnection[]> => {
    assertOpen()
    const contents = await readFile(filePath, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (contents === null) return []
    if (contents.length > 4 * 1024 * 1024) throw new Error('The model connection settings exceed their size limit')
    try {
      const entries = storedFile.parse(JSON.parse(contents)).connections
      if (new Set(entries.map(entry => entry.id)).size !== entries.length) throw new Error()
      return entries.map(entry => ({ ...entry, baseUrl: normalizeModelBaseUrl(entry.baseUrl) }))
    } catch { throw new Error('The saved model connection settings are invalid') }
  }
  const save = (connections: StoredConnection[]) => writeAtomicTextFile(filePath, JSON.stringify({ version: 1, connections }) + '\n')
  const requireEntry = (entries: StoredConnection[], id: string) => {
    const entry = entries.find(entry => entry.id === id)
    if (!entry) throw new Error('This model connection no longer exists')
    return entry
  }
  const storedCredential = (entry: StoredConnection): Credential | null => {
    if (entry.archived) return null
    if (entry.keyStorage === 'session') return ephemeral.get(entry.id) ?? null
    if (!entry.encryptedCredential || !encryption.available()) return null
    try { return credential.parse(JSON.parse(encryption.decrypt(Buffer.from(entry.encryptedCredential, 'base64')))) }
    catch { return null }
  }
  const summary = (entry: StoredConnection): AgentModelConnection => {
    const { encryptedCredential: _secret, ...fields } = entry
    return { ...fields, hasKey: Boolean(storedCredential(entry)?.apiKey) }
  }
  const scope = (id: string) => {
    let value = scopes.get(id)
    if (!value) { value = new AbortController(); scopes.set(id, value) }
    return value.signal
  }
  const invalidate = (id: string) => {
    scopes.get(id)?.abort(); scopes.delete(id)
    for (const listener of listeners) listener()
  }
  const mutate = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = tail.then(operation)
    tail = result.then(() => undefined, () => undefined)
    return result
  }
  const secretFor = (entries: StoredConnection[], input: { id?: string; baseUrl: string; apiKey?: string }) => {
    const baseUrl = normalizeModelBaseUrl(input.baseUrl)
    if (input.apiKey !== undefined) return { baseUrl, apiKey: validateModelKey(input.apiKey) }
    const entry = input.id ? requireEntry(entries, input.id) : null
    if (!entry || entry.baseUrl !== baseUrl) throw new Error('Enter a key for this API base URL')
    const previous = storedCredential(entry)
    return { baseUrl, apiKey: validateModelKey(previous?.apiKey ?? ''), credentialGeneration: previous?.credentialGeneration }
  }
  const api: AgentModelConnectionsApi = {
    async list() { await tail; return (await read()).map(summary) },
    save(input: AgentModelConnectionInput) {
      return mutate(async () => {
        const entries = await read()
        const id = input.id ?? randomUUID()
        const previous = input.id ? requireEntry(entries, input.id) : null
        const parsed = metadata.safeParse({ ...input, id, archived: false, baseUrl: normalizeModelBaseUrl(input.baseUrl) })
        if (!parsed.success) throw new Error('Enter a name, API base URL, model and key storage preference')
        if ((!previous || previous.archived) && entries.filter(entry => !entry.archived).length >= 32)
          throw new Error('Remove a model connection before adding another')
        if (!previous && entries.length >= 128) throw new Error('Restore an existing connection instead of creating another')
        const entry = parsed.data
        const current = secretFor(entries, { id: input.id ?? undefined, baseUrl: entry.baseUrl, apiKey: input.apiKey })
        const prior = previous ? storedCredential(previous) : null
        const next: Credential = { apiKey: current.apiKey, credentialGeneration:
          previous?.baseUrl === entry.baseUrl && prior?.apiKey === current.apiKey
            ? prior.credentialGeneration : randomUUID() }
        let encryptedCredential: string | undefined
        if (entry.keyStorage === 'device') {
          if (!encryption.available()) throw new Error('Secure key storage is unavailable. Choose this app session instead.')
          encryptedCredential = encryption.encrypt(JSON.stringify(next)).toString('base64')
        }
        const stored = { ...entry, ...(encryptedCredential ? { encryptedCredential } : {}) }
        await save([...entries.filter(item => item.id !== id), stored])
        if (entry.keyStorage === 'session') ephemeral.set(id, next)
        else ephemeral.delete(id)
        invalidate(id)
        return summary(stored)
      })
    },
    forgetKey(id) {
      return mutate(async () => {
        const entries = await read(); requireEntry(entries, id)
        await save(entries.map(entry => entry.id === id ? { ...entry, encryptedCredential: undefined } : entry))
        ephemeral.delete(id); invalidate(id)
      })
    },
    remove(id) {
      return mutate(async () => {
        const entries = await read(); requireEntry(entries, id)
        await save(entries.map(entry => entry.id === id ? { ...entry, encryptedCredential: undefined, archived: true } : entry))
        ephemeral.delete(id); invalidate(id)
      })
    },
    async models(input, signal) {
      await tail
      const entries = await read()
      const combined = AbortSignal.any([lifetime.signal, ...(signal ? [signal] : []), ...(input.id ? [scope(input.id)] : [])])
      combined.throwIfAborted()
      return http.models(secretFor(entries, input), combined)
    },
    onChanged(handler) { listeners.add(handler); return () => { listeners.delete(handler) } }
  }
  return {
    api,
    async connection(id: string) {
      await tail
      const entries = await read(), entry = requireEntry(entries, id)
      if (entry.archived) throw new Error('This model connection was removed. Restore it in Settings to continue.')
      return { ...summary(entry), ...secretFor(entries, { id, baseUrl: entry.baseUrl }), signal: scope(id) }
    },
    dispose() { disposed = true; lifetime.abort(); scopes.forEach(value => value.abort()); scopes.clear(); ephemeral.clear(); listeners.clear() }
  }
}
