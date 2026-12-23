import { z } from 'zod'
import type { ChatMessage } from '@tylina/agent-harness/protocol'
import { responsesReplaySchema } from '@tylina/agent-harness/responses-protocol'
import { journalSchema } from './journal'
import { browserAgentUsageSchema } from '@tylina/agent-harness/usage'
import { modelInfoSchema } from '@tylina/agent-harness/model-capabilities'
import { openAgentDatabase } from './database'

const text = z.string().max(4 * 1024 * 1024)
const messageSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('system'), content: text }),
  z.object({ role: z.literal('user'), content: z.union([text, z.array(z.union([
    z.object({ type: z.literal('text'), text }),
    z.object({ type: z.literal('image_url'), image_url: z.object({ url: z.string().max(24 * 1024 * 1024) }) })
  ])).max(128)]) }),
  z.object({ role: z.literal('tool'), tool_call_id: z.string().max(512), content: text,
    isError: z.literal(true).optional() }),
  z.object({ role: z.literal('assistant'), content: text.nullable(), reasoning_content: text.optional(), responses_replay: responsesReplaySchema.optional(),
    tool_calls: z.array(z.object({ id: z.string().max(512), type: z.literal('function'),
      function: z.object({ name: z.string().max(256), arguments: z.string().max(512 * 1024) }) })).max(64).optional() })
])
const sessionSchema = z.object({ version: z.literal(1), revision: z.number().int().nonnegative(), id: z.uuid(), rootPath: z.string().min(1).max(8192),
  connectionId: z.uuid(), title: z.string().max(256), model: z.string().min(1).max(256), updatedAt: z.number().finite(),
  reasoningEffort: z.string().min(1).max(64).optional(),
  harness: z.enum(['ai-sdk', 'pi']).optional(),
  modelCatalog: z.object({ baseUrl: z.string().max(8192), models: z.array(z.string().min(1).max(256)).max(1000), details: z.array(modelInfoSchema).max(1000).optional() }).optional(),
  outcome: z.object({ status: z.enum(['idle', 'running', 'completed', 'failed', 'cancelled']), error: z.string().max(8192).nullable() }),
  messages: z.array(messageSchema).max(8192), journal: z.array(journalSchema).max(16384), usage: browserAgentUsageSchema.optional() })
export type StoredAgentSession = z.infer<typeof sessionSchema>
const request = <T>(value: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  value.onsuccess = () => resolve(value.result); value.onerror = () => reject(value.error)
})

export function repairInterruptedSession(session: StoredAgentSession): boolean {
  const repaired: ChatMessage[] = []
  let pending = new Set<string>(), changed = false
  const finish = () => {
    for (const id of pending) {
      repaired.push({ role: 'tool', tool_call_id: id, isError: true,
        content: 'The browser closed before this tool result was recorded. The action may have completed; ' +
          'inspect current files before deciding what to do. Do not replay this call automatically.' })
      changed = true
    }
    pending.clear()
  }
  for (const message of session.messages) {
    if (message.role === 'tool') {
      if (!pending.delete(message.tool_call_id)) throw new Error('The saved conversation contains an unmatched tool result')
    } else {
      finish()
      if (message.role === 'assistant' && message.tool_calls) {
        pending = new Set(message.tool_calls.map((call) => call.id))
        if (pending.size !== message.tool_calls.length) throw new Error('The saved conversation repeats a tool call')
      }
    }
    repaired.push(message)
  }
  finish()
  session.messages = repaired
  for (const entry of session.journal) if (entry.kind === 'tool' && entry.status === 'in_progress') {
    entry.status = 'failed'; entry.output = 'The browser closed before completion was recorded. Review the current workspace before continuing.'; changed = true
  }
  if (session.outcome.status === 'running' || changed) {
    if (session.usage) session.usage.complete = false
    session.outcome = { status: 'failed', error: 'This response was interrupted. Completed edits were kept; inspect the current workspace before continuing.' }
    changed = true
  }
  return changed
}

/** Conversations have their own database; workspace ZIP, Git and History cannot include account or chat state. */
export function createAgentSessionStorage(name: string) {
  let opening: Promise<IDBDatabase> | null = null, disposed = false
  const open = async () => {
    if (disposed) throw new Error('Agent session storage was closed')
    if (!opening) {
      opening = openAgentDatabase(name).then((db) => {
        db.onversionchange = () => { db.close(); opening = null }
        if (disposed) { db.close(); throw new Error('Agent session storage was closed') }
        return db
      }).catch((error) => { opening = null; throw error })
    }
    return opening
  }
  const write = async (operation: (store: IDBObjectStore, summaries: IDBObjectStore, tx: IDBTransaction) => void | Promise<void>) => {
    const db = await open()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['sessions', 'summaries', 'piFiles', 'piChunks', 'piUsage'], 'readwrite')
      tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error ?? new Error('The conversation could not be saved'))
      tx.onerror = () => undefined
      try {
        Promise.resolve(operation(tx.objectStore('sessions'), tx.objectStore('summaries'), tx)).catch((error) => { tx.abort(); reject(error) })
      } catch (error) { tx.abort(); reject(error) }
    })
  }
  return {
    async save(value: StoredAgentSession) {
      const parsed = sessionSchema.safeParse(value)
      if (!parsed.success) throw new Error('The conversation contains invalid or oversized data and could not be saved')
      const snapshot = parsed.data
      if (new TextEncoder().encode(JSON.stringify(snapshot)).length > 64 * 1024 * 1024) throw new Error('The conversation reached its storage limit; start a new session')
      await write(async (store, summaries) => {
        const current = await request(store.get(snapshot.id))
        if (!current && snapshot.revision !== 0) throw new Error('This conversation was deleted in another tab')
        if ((current?.revision ?? 0) !== snapshot.revision) throw new Error('This conversation changed in another tab. Close and reopen it before continuing.')
        store.put({ ...snapshot, revision: snapshot.revision + 1 })
        const { id, title, updatedAt, rootPath, connectionId } = snapshot
        summaries.put({ id, title, updatedAt, rootPath, connectionId })
      })
      value.revision = snapshot.revision + 1
    },
    async read(id: string): Promise<StoredAgentSession | null> {
      const db = await open(), value = await request(db.transaction('sessions').objectStore('sessions').get(id))
      if (value === undefined) return null
      const parsed = sessionSchema.safeParse(value)
      if (!parsed.success) throw new Error('The saved conversation contains invalid or oversized data and could not be opened')
      return parsed.data
    },
    async recover(id: string, rootPath: string): Promise<StoredAgentSession | null> {
      let recovered: StoredAgentSession | null = null
      // A closing page can still commit its final checkpoint. Read and repair in
      // one transaction so restoration cannot race that checkpoint or another tab.
      await write(async (store) => {
        const value = await request(store.get(id))
        if (value === undefined) return
        const parsed = sessionSchema.safeParse(value)
        if (!parsed.success) throw new Error('The saved conversation contains invalid or oversized data and could not be opened')
        if (parsed.data.rootPath !== rootPath) throw new Error('The conversation is not available in this workspace')
        recovered = parsed.data
        if (repairInterruptedSession(recovered)) {
          recovered.revision += 1
          store.put(recovered)
        }
      })
      return recovered
    },
    async list(rootPath: string, connectionId?: string) {
      const db = await open(), index = db.transaction('summaries').objectStore('summaries').index('workspace')
      // Cursor projection avoids cloning every stored conversation just to open the history menu.
      const values: { id: string; title: string; updatedAt: number }[] = []
      await new Promise<void>((resolve, reject) => {
        const cursor = index.openCursor(connectionId ? IDBKeyRange.only([rootPath, connectionId]) :
          IDBKeyRange.bound([rootPath], [rootPath, []], false, true))
        cursor.onerror = () => reject(cursor.error)
        cursor.onsuccess = () => {
          const item = cursor.result
          if (!item) { resolve(); return }
          const value = item.value
          if (typeof value.id === 'string' && typeof value.title === 'string' && Number.isFinite(value.updatedAt)) {
            values.push({ id: value.id, title: value.title, updatedAt: value.updatedAt })
          }
          item.continue()
        }
      })
      return values.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
    },
    async remove(id: string) { await write(async (store, summaries, tx) => {
      const files: { path: string; content: string | null }[] = await request(tx.objectStore('piFiles').index('scope').getAll(id))
      for (const file of files) {
        if (file.content) tx.objectStore('piChunks').delete(IDBKeyRange.bound([file.content, 0], [file.content, Number.MAX_SAFE_INTEGER]))
        tx.objectStore('piFiles').delete([id, file.path])
      }
      tx.objectStore('piUsage').delete(id)
      store.delete(id); summaries.delete(id)
    }) },
    dispose() { disposed = true; void opening?.then((db) => db.close()).catch(() => undefined) }
  }
}
