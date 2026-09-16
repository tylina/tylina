import { browserFileToolLocations } from '../tool-locations'
import { z } from 'zod'
import type { LaneSnapshot } from '@earendil-works/pi-agent-core'
import type { AssistantMessage, UserMessage } from '@earendil-works/pi-ai'
import { journalSchema, type JournalEntry } from '../journal'
import { createBrowserAgentUsage, recordBrowserAgentUsage } from '../usage'

const usageSchema = z.object({ input: z.number().int().nonnegative().max(10_000_000_000),
  output: z.number().int().nonnegative().max(10_000_000_000), total: z.number().int().nonnegative().max(10_000_000_000) })
type ToolEntry = Extract<JournalEntry, { kind: 'tool' }>
const interrupted = 'The browser stopped before this tool result was recorded. Inspect the current document before continuing; the action may have completed.'

export interface PiProjectedToolInvocation {
  id: string
  name: string
  arguments: unknown
}

/** Pi is authoritative; the shared Dock journal is a reconstructible, bounded presentation. */
export function projectPiConversation(snapshot: Pick<LaneSnapshot, 'transcript' | 'operation'>,
  toolInfo: (invocation: PiProjectedToolInvocation) => { title: string; edit: boolean } =
    ({ name }) => ({ title: name, edit: false })) {
  const journal: JournalEntry[] = [], pending = new Map<string, ToolEntry>()
  let usage = createBrowserAgentUsage(true)
  const assistant = (message: AssistantMessage, id: string) => {
    const reported = (message as AssistantMessage & { tylinaUsage?: unknown }).tylinaUsage
    usage = recordBrowserAgentUsage(usage, message.model, reported == null ? null : usageSchema.parse(reported))
    for (const [index, part] of message.content.entries()) {
      if (part.type === 'text' || part.type === 'thinking') {
        const text = part.type === 'text' ? part.text : part.thinking
        if (text) journal.push({ kind: 'message', id: `${id}:${index}`, role: part.type === 'text' ? 'agent' : 'thought', text })
      } else if (part.type === 'toolCall') {
        const toolId = `${id}:${part.id}`
        const info = toolInfo({ id: toolId, name: part.name, arguments: part.arguments })
        const locations = browserFileToolLocations(part.name, part.arguments)
        const entry: ToolEntry = { kind: 'tool', id: toolId, name: info.title, edit: info.edit,
          ...(locations.length ? { locations } : {}),
          input: JSON.stringify(part.arguments), status: 'failed', output: interrupted }
        pending.set(part.id, entry); journal.push(entry)
      }
    }
  }
  for (const entry of snapshot.transcript) {
    if (entry.type !== 'message') continue
    const message = entry.message
    if (message.role === 'assistant') assistant(message, entry.id)
    else if (message.role === 'user') {
      const user = message as UserMessage & { tylinaPrompt?: unknown; tylinaVerification?: unknown }
      if (typeof user.tylinaVerification === 'string') journal.push({ kind: 'message', id: entry.id, role: 'thought', text: user.tylinaVerification })
      else if (user.tylinaPrompt !== undefined) {
        const item = journalSchema.parse(user.tylinaPrompt)
        if (item.kind !== 'user') throw new Error('The Pi conversation has invalid prompt metadata')
        journal.push({ ...item, id: entry.id })
      } else journal.push({ kind: 'user', id: entry.id, text: typeof user.content === 'string' ? user.content :
        user.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n'), skill: null, attachments: [] })
    } else if (message.role === 'toolResult') {
      const tool = pending.get(message.toolCallId)
      if (!tool) throw new Error('The Pi conversation has an unmatched tool receipt')
      tool.status = message.isError ? 'failed' : 'completed'
      tool.output = message.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n').slice(0, 256 * 1024)
      pending.delete(message.toolCallId)
    }
  }
  if (snapshot.operation?.streamingMessage) assistant(snapshot.operation.streamingMessage, `${snapshot.operation.id}:partial`)
  if (snapshot.operation) usage.complete = false
  if (journal.length > 16384) throw new Error('The Pi conversation reached its display limit; start a new conversation')
  // Apply the same limits as the shared saved-session boundary before presenting restored content.
  return { journal: journal.map((entry) => journalSchema.parse(entry)), usage, interrupted: snapshot.operation !== null }
}
