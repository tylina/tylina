import type {
  SessionUpdate,
  ToolCallContent
} from '@agentclientprotocol/sdk'

import type {
  WorkspaceAgentToolDetails
} from '@tylina/editor-host/workspace-agent'

const MAX_DETAIL_LENGTH = 16 * 1024
const MAX_VALUE_STRING_LENGTH = 4 * 1024
const MAX_COLLECTION_LENGTH = 24
const MAX_VALUE_DEPTH = 5

type ToolCallSessionUpdate = Extract<
  SessionUpdate,
  { sessionUpdate: 'tool_call' | 'tool_call_update' }
>

export function projectWorkspaceAgentToolDetails(
  update: ToolCallSessionUpdate
): WorkspaceAgentToolDetails | undefined {
  const details: WorkspaceAgentToolDetails = {}
  if (Object.hasOwn(update, 'rawInput')) {
    details.input = formatUnknownValue(unwrapMcpInput(update.rawInput))
  }
  if (Object.hasOwn(update, 'content')) {
    details.content = formatToolContent(update.content)
  }
  if (Object.hasOwn(update, 'rawOutput')) {
    details.output = formatMcpOutput(update.rawOutput) ?? formatUnknownValue(update.rawOutput)
  }
  return Object.keys(details).length > 0 ? details : undefined
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined
}

function unwrapMcpInput(value: unknown): unknown {
  const input = record(value)
  return input && typeof input.server === 'string' && typeof input.tool === 'string'
    && record(input.arguments) ? input.arguments : value
}

/** Project the MCP content once; keep binary data in the model transport, out of text details. */
function formatMcpOutput(value: unknown): string | undefined {
  const outer = record(value), result = record(outer?.result) ?? outer
  if (!Array.isArray(result?.content)) return undefined
  const parts: string[] = []
  for (const value of result.content.slice(0, MAX_COLLECTION_LENGTH)) {
    const block = record(value)
    if (block?.type === 'text' && typeof block.text === 'string') {
      parts.push(truncate(block.text, MAX_DETAIL_LENGTH))
    } else if (block?.type === 'image') {
      parts.push(`Image · ${typeof block.mimeType === 'string' ? block.mimeType : 'image'}`)
    } else if (block?.type === 'resource_link' && typeof block.uri === 'string') {
      parts.push(`${block.title ?? block.name ?? 'Resource'}\n${block.uri}`)
    }
  }
  if (outer?.error != null) parts.push(formatUnknownValue(outer.error) ?? 'Tool failed')
  if (result.isError === true && !parts.length) parts.push('Tool failed')
  return parts.length ? truncate(parts.join('\n\n'), MAX_DETAIL_LENGTH) : undefined
}

function formatToolContent(
  content: ToolCallContent[] | null | undefined
): string | null {
  if (!content?.length) return null
  const text = content
    .slice(0, MAX_COLLECTION_LENGTH)
    .map(formatToolContentItem)
    .filter((item): item is string => Boolean(item))
    .join('\n\n')
  return text ? truncate(text, MAX_DETAIL_LENGTH) : null
}

function formatToolContentItem(item: ToolCallContent): string | null {
  switch (item.type) {
    case 'diff':
      return truncate([
        item.path,
        item.oldText == null
          ? '--- new file'
          : `--- previous\n${truncate(item.oldText, MAX_VALUE_STRING_LENGTH)}`,
        `+++ current\n${truncate(item.newText, MAX_VALUE_STRING_LENGTH)}`
      ].join('\n'), MAX_DETAIL_LENGTH)
    case 'terminal':
      return `Terminal ${item.terminalId}`
    case 'content':
      switch (item.content.type) {
        case 'text':
          return truncate(item.content.text, MAX_DETAIL_LENGTH)
        case 'resource_link':
          return `${item.content.title ?? item.content.name}\n${item.content.uri}`
        case 'resource':
          return 'text' in item.content.resource
            ? truncate(
                `${item.content.resource.uri}\n${item.content.resource.text}`,
                MAX_DETAIL_LENGTH
              )
            : `${item.content.resource.uri}\n${item.content.resource.mimeType ?? 'binary resource'}`
        case 'image':
          return `Image · ${item.content.mimeType}${
            item.content.uri ? `\n${item.content.uri}` : ''
          }`
        case 'audio':
          return `Audio · ${item.content.mimeType}`
      }
  }
}

function formatUnknownValue(value: unknown): string | null {
  if (value === undefined) return null
  if (typeof value === 'string') {
    return truncate(value, MAX_DETAIL_LENGTH)
  }
  try {
    return truncate(
      JSON.stringify(normalizeUnknownValue(value, 0, new WeakSet()), null, 2),
      MAX_DETAIL_LENGTH
    )
  } catch {
    return truncate(String(value), MAX_DETAIL_LENGTH)
  }
}

function normalizeUnknownValue(
  value: unknown,
  depth: number,
  seen: WeakSet<object>
): unknown {
  if (typeof value === 'string') {
    return truncate(value, MAX_VALUE_STRING_LENGTH)
  }
  if (
    value === null ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) return value
  if (typeof value === 'bigint') return value.toString()
  if (typeof value !== 'object') return String(value)
  if (seen.has(value)) return '[Circular]'
  if (depth >= MAX_VALUE_DEPTH) {
    return Array.isArray(value) ? '[Array]' : '[Object]'
  }

  seen.add(value)
  let normalized: unknown
  if (Array.isArray(value)) {
    normalized = value.slice(0, MAX_COLLECTION_LENGTH).map((item) =>
      normalizeUnknownValue(item, depth + 1, seen)
    )
  } else {
    normalized = Object.fromEntries(
      Object.keys(value)
        .filter((key) => key !== '_meta' && !(key === 'data' && ['image', 'audio'].includes(String((value as Record<string, unknown>).type))))
        .slice(0, MAX_COLLECTION_LENGTH)
        .map((key) => [
          key,
          normalizeUnknownValue(
            (value as Record<string, unknown>)[key],
            depth + 1,
            seen
          )
        ])
    )
  }
  seen.delete(value)
  return normalized
}

function truncate(value: string, maximum: number): string {
  return value.length <= maximum
    ? value
    : `${value.slice(0, Math.max(0, maximum - 1))}…`
}
