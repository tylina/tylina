import { summarizeWorkspaceAgentAttachment } from '@tylina/agent-tools/prompt'
import { createSafeFileStem } from '@tylina/editor-host/export-filenames'

import type { StoredAgentSession } from './storage'
import { renderJournalToolInput } from './journal'

const MAX_MESSAGE_CHARACTERS = 256 * 1024
const MAX_TOOL_DETAIL_CHARACTERS = 64 * 1024
export const MAX_BROWSER_AGENT_SESSION_LOG_BYTES = 4 * 1024 * 1024
const EXPORT_BUDGET_RESERVE_BYTES = 16 * 1024

interface TruncatedField {
  field: string
  omittedCharacters: number
}

interface ExportLimits {
  byteBudget: number
  truncated: boolean
  omittedEntries: number
  truncatedFields: number
  omittedInvocations: number
  omittedInvocationValues: number
}

type EntryLimits = Pick<
  ExportLimits,
  'truncatedFields' | 'omittedInvocations' | 'omittedInvocationValues'
>

function boundedText(
  value: string,
  limit: number,
  field: string,
  truncated: TruncatedField[]
): string {
  if (value.length <= limit) return value
  const omitted = value.length - limit
  truncated.push({ field, omittedCharacters: omitted })
  return `${value.slice(0, limit)}\n\n[truncated ${omitted.toLocaleString('en-US')} characters]`
}

/**
 * Export the durable journal plus bounded invocation evidence. Provider model
 * messages contain system and connection state, so they never enter this log.
 */
export function createBrowserAgentSessionLog(session: StoredAgentSession): {
  filename: string
  text: string
} {
  const limits: ExportLimits = {
    byteBudget: MAX_BROWSER_AGENT_SESSION_LOG_BYTES,
    truncated: false,
    omittedEntries: 0,
    truncatedFields: 0,
    omittedInvocations: 0,
    omittedInvocationValues: 0
  }
  const value = {
    format: 'tylina-agent-session-log',
    version: 1,
    session: {
      id: session.id,
      title: session.title,
      workspaceRootPath: session.rootPath,
      model: session.model,
      updatedAt: new Date(session.updatedAt).toISOString(),
      outcome: session.outcome,
      usage: session.usage ?? null
    },
    entries: [] as unknown[],
    limits
  }
  const encoder = new TextEncoder()
  const baseBytes = encoder.encode(JSON.stringify(value)).byteLength
  let remaining = Math.max(
    0,
    MAX_BROWSER_AGENT_SESSION_LOG_BYTES - baseBytes - EXPORT_BUDGET_RESERVE_BYTES
  )
  for (let index = 0; index < session.journal.length; index += 1) {
    const projected = projectEntry(session.journal[index])
    const cost = encoder.encode(JSON.stringify(projected.value)).byteLength + 1
    if (cost > remaining) {
      limits.omittedEntries = session.journal.length - index
      limits.truncated = true
      break
    }
    value.entries.push(projected.value)
    limits.truncatedFields += projected.limits.truncatedFields
    limits.omittedInvocations += projected.limits.omittedInvocations
    limits.omittedInvocationValues += projected.limits.omittedInvocationValues
    remaining -= cost
  }
  limits.truncated ||= limits.truncatedFields > 0 || limits.omittedInvocations > 0 ||
    limits.omittedInvocationValues > 0
  const stem = createSafeFileStem(session.title).slice(0, 80) || 'agent-session'
  const pretty = `${JSON.stringify(value, null, 2)}\n`
  const text = encoder.encode(pretty).byteLength <= MAX_BROWSER_AGENT_SESSION_LOG_BYTES
    ? pretty
    : `${JSON.stringify(value)}\n`
  if (encoder.encode(text).byteLength > MAX_BROWSER_AGENT_SESSION_LOG_BYTES) {
    throw new Error('The bounded Agent session log exceeded its export budget')
  }
  return {
    filename: `${stem}-session-log.json`,
    text
  }
}

function projectEntry(
  entry: StoredAgentSession['journal'][number]
): { value: object; limits: EntryLimits } {
  const limits: EntryLimits = {
    truncatedFields: 0,
    omittedInvocations: 0,
    omittedInvocationValues: 0
  }
  const truncated: TruncatedField[] = []
  const finish = <T extends object>(projected: T) => {
    limits.truncatedFields += truncated.length
    return {
      value: truncated.length ? { ...projected, truncated } : projected,
      limits
    }
  }
  if (entry.kind === 'user') {
    return finish({
      kind: entry.kind,
      id: entry.id,
      text: withoutImageDataUrls(
        boundedText(entry.text, MAX_MESSAGE_CHARACTERS, 'text', truncated)
      ),
      skill: entry.skill,
      attachments: entry.attachments.map(summarizeWorkspaceAgentAttachment)
    })
  }
  if (entry.kind === 'message') {
    return finish({
      kind: entry.role,
      id: entry.id,
      text: withoutImageDataUrls(
        boundedText(entry.text, MAX_MESSAGE_CHARACTERS, 'text', truncated)
      )
    })
  }
  const invocation = entry.invocation ?? null
  if (!invocation) limits.omittedInvocations += 1
  else {
    limits.omittedInvocationValues += invocation.omissions.length +
      (invocation.omittedOmissionRecords ?? 0)
  }
  return finish({
    kind: entry.kind,
    id: entry.id,
    title: entry.name,
    arguments: withoutImageDataUrls(
      boundedText(
        renderJournalToolInput(entry),
        MAX_TOOL_DETAIL_CHARACTERS,
        'arguments',
        truncated
      )
    ),
    canonicalInvocation: invocation,
    ...(invocation ? {} : {
      omissions: [{ field: 'canonicalInvocation', reason: 'not-recorded' }]
    }),
    result: entry.output === undefined
      ? null
      : withoutImageDataUrls(
          boundedText(
            entry.output,
            MAX_TOOL_DETAIL_CHARACTERS,
            'result',
            truncated
          )
        ),
    status: entry.status,
    mutatesWorkspace: entry.edit,
    ...(entry.imageDelivery
      ? { imageDelivery: entry.imageDelivery }
      : {}),
    locations: entry.locations ?? []
  })
}

function withoutImageDataUrls(value: string): string {
  return value.replace(
    /data:image\/[a-z0-9.+-]+(?:;[^,\s]*)?,[^\s"')\]}]*/giu,
    '[omitted image data URL]'
  )
}
