import type { SessionUpdate } from '@agentclientprotocol/sdk'

import type {
  WorkspaceAgentToolReceipt,
  WorkspaceAgentToolReceiptValue
} from '@tylina/editor-host/workspace-agent'

const MAX_COMMAND_LENGTH = 128
const MAX_STRING_LENGTH = 16 * 1024
const MAX_COLLECTION_LENGTH = 64
const MAX_DEPTH = 6

type ToolCallSessionUpdate = Extract<
  SessionUpdate,
  { sessionUpdate: 'tool_call' | 'tool_call_update' }
>

/** Keep canonical audit evidence separate from the readable disclosure rendered in the UI. */
export function projectWorkspaceAgentToolReceipt(
  update: ToolCallSessionUpdate
): WorkspaceAgentToolReceipt | undefined {
  const invocation = projectTylinaInvocation(update)
  const structuredContent = projectStructuredContent(update.rawOutput)
  if (!invocation && !structuredContent) return undefined
  return {
    ...(invocation ?? {}),
    ...(structuredContent ? { structuredContent } : {})
  }
}

function projectTylinaInvocation(
  update: ToolCallSessionUpdate
): Pick<WorkspaceAgentToolReceipt, 'command' | 'args'> | undefined {
  const rawInput = record(update.rawInput)
  if (!rawInput) return undefined
  const wrapped = typeof rawInput.server === 'string' &&
    rawInput.server.toLocaleLowerCase() === 'tylina' &&
    rawInput.tool === 'tylina'
  const displayName = update.name ?? update.title
  const direct = displayName === 'mcp.Tylina.tylina' || displayName === 'tylina'
  const request = wrapped
    ? record(rawInput.arguments)
    : direct
      ? rawInput
      : undefined
  if (!request || typeof request.command !== 'string' ||
    request.command.length === 0 || request.command.length > MAX_COMMAND_LENGTH) return undefined
  const args = normalizeRecord(record(request.args) ?? {})
  return args ? { command: request.command, args } : undefined
}

function projectStructuredContent(
  rawOutput: unknown
): { [key: string]: WorkspaceAgentToolReceiptValue } | undefined {
  const outer = record(rawOutput)
  if (!outer || outer.error != null) return undefined
  const result = record(outer.result) ?? outer
  if (result.isError === true) return undefined
  return normalizeRecord(record(result.structuredContent))
}

function normalizeRecord(
  value: Record<string, unknown> | undefined
): { [key: string]: WorkspaceAgentToolReceiptValue } | undefined {
  if (!value) return undefined
  const normalized = normalizeValue(value, 0, new WeakSet())
  return normalized !== null && typeof normalized === 'object' && !Array.isArray(normalized)
    ? normalized
    : undefined
}

function normalizeValue(
  value: unknown,
  depth: number,
  seen: WeakSet<object>
): WorkspaceAgentToolReceiptValue | undefined {
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string') return value.slice(0, MAX_STRING_LENGTH)
  if (typeof value !== 'object' || depth >= MAX_DEPTH || seen.has(value)) return undefined
  seen.add(value)
  let normalized: WorkspaceAgentToolReceiptValue
  if (Array.isArray(value)) {
    normalized = value.slice(0, MAX_COLLECTION_LENGTH)
      .map((item) => normalizeValue(item, depth + 1, seen))
      .filter((item): item is WorkspaceAgentToolReceiptValue => item !== undefined)
  } else {
    normalized = Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== '_meta')
        .slice(0, MAX_COLLECTION_LENGTH)
        .flatMap(([key, item]) => {
          const projected = normalizeValue(item, depth + 1, seen)
          return projected === undefined ? [] : [[key, projected]]
        })
    )
  }
  seen.delete(value)
  return normalized
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}
