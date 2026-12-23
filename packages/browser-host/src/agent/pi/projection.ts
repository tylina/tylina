import { browserFileToolLocations } from '../tool-locations'
import { z } from 'zod'
import type { LaneSnapshot } from '@earendil-works/pi-agent-core'
import type { AssistantMessage, ToolResultMessage, UserMessage } from '@earendil-works/pi-ai'
import { TYLINA_COMMANDS } from '@tylina/agent-tools/commands'
import { renderTylinaToolResult, renderToolInvocation } from '@tylina/agent-tools/result-text'
import { journalSchema, type JournalEntry } from '../journal'
import {
  renderAgentToolContent,
  type StoredToolImageDelivery
} from '@tylina/agent-harness/tool-result-content'
import { createCanonicalToolInvocation } from '../tool-invocation'
import { createBrowserAgentUsage, recordBrowserAgentUsage } from '@tylina/agent-harness/usage'

const usageSchema = z.object({ input: z.number().int().nonnegative().max(10_000_000_000),
  output: z.number().int().nonnegative().max(10_000_000_000), total: z.number().int().nonnegative().max(10_000_000_000) })
type ToolEntry = Extract<JournalEntry, { kind: 'tool' }>
const interrupted = 'The browser stopped before this tool result was recorded. Inspect the current document before continuing; the action may have completed.'

export interface PiProjectedToolInvocation {
  id: string
  name: string
  arguments: unknown
}

export interface PiProjectedToolInfo {
  title: string
  edit: boolean
  historical?: boolean
  imageDelivery?: StoredToolImageDelivery
}

/** Pi is authoritative; the shared Dock journal is a reconstructible, bounded presentation. */
export function projectPiConversation(snapshot: Pick<LaneSnapshot, 'transcript' | 'operation'>,
  toolInfo: (invocation: PiProjectedToolInvocation) => PiProjectedToolInfo =
    ({ name }) => ({ title: name, edit: false }),
  currentImageDelivery: StoredToolImageDelivery = 'unknown') {
  const journal: JournalEntry[] = [], pending = new Map<string, ToolEntry>()
  const pendingImageDelivery = new Map<string, StoredToolImageDelivery>()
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
          invocation: createCanonicalToolInvocation(part.name, part.arguments),
          input: renderToolInvocation(part.name, part.arguments), status: 'failed', output: interrupted }
        pendingImageDelivery.set(
          part.id,
          info.historical
            ? info.imageDelivery ?? 'unknown'
            : currentImageDelivery
        )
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
      const imageDelivery = pendingImageDelivery.get(message.toolCallId) ?? 'unknown'
      if (message.content.some((part) => part.type === 'image')) {
        tool.imageDelivery = imageDelivery
      }
      tool.output = renderAgentToolContent(
        restoreReadableTylinaContent(tool, message),
        imageDelivery
      )
      pending.delete(message.toolCallId)
      pendingImageDelivery.delete(message.toolCallId)
    }
  }
  if (snapshot.operation?.streamingMessage) assistant(snapshot.operation.streamingMessage, `${snapshot.operation.id}:partial`)
  if (snapshot.operation) usage.complete = false
  if (journal.length > 16384) throw new Error('The Pi conversation reached its display limit; start a new conversation')
  // Apply the same limits as the shared saved-session boundary before presenting restored content.
  return { journal: journal.map((entry) => journalSchema.parse(entry)), usage, interrupted: snapshot.operation !== null }
}

/**
 * Pi keeps structured tool details alongside the model-facing content. Older
 * Tylina sessions stored the same value as a JSON text envelope; restore that
 * one known envelope through the shared readable renderer. Authored JSON and
 * records without a matching structured value remain byte-for-byte untouched.
 */
function restoreReadableTylinaContent(
  tool: ToolEntry,
  message: ToolResultMessage
): ToolResultMessage['content'] {
  if (message.toolName !== 'tylina' || !isRecord(message.details)) return message.content
  const text = message.content.filter((part) => part.type === 'text')
  if (text.length !== 1) return message.content
  let parsed: unknown
  try { parsed = JSON.parse(text[0].text) } catch { return message.content }
  if (!sameJsonValue(parsed, message.details)) return message.content
  let invocation: unknown
  try { invocation = JSON.parse(tool.invocation?.argumentsJson ?? '') } catch { return message.content }
  if (!isRecord(invocation) || typeof invocation.command !== 'string') return message.content
  const operation = TYLINA_COMMANDS[invocation.command]
  if (!operation) return message.content
  let emitted = false
  const content: ToolResultMessage['content'] = []
  for (const part of message.content) {
    if (part.type !== 'text') {
      content.push(part)
      continue
    }
    if (emitted) continue
    emitted = true
    content.push({
      type: 'text', text: renderTylinaToolResult(operation, message.details as object)
    })
  }
  return content
}

function sameJsonValue(left: unknown, right: unknown, depth = 0): boolean {
  if (Object.is(left, right)) return true
  if (depth >= 32 || typeof left !== 'object' || left === null ||
    typeof right !== 'object' || right === null) return false
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
      left.every((value, index) => sameJsonValue(value, right[index], depth + 1))
  }
  const leftRecord = left as Record<string, unknown>
  const rightRecord = right as Record<string, unknown>
  const keys = Object.keys(leftRecord)
  return keys.length === Object.keys(rightRecord).length &&
    keys.every((key) => Object.hasOwn(rightRecord, key) &&
      sameJsonValue(leftRecord[key], rightRecord[key], depth + 1))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
