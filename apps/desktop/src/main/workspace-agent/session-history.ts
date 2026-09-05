import type { SessionInfo } from '@agentclientprotocol/sdk'

import {
  normalizeWorkspaceAgentId,
  normalizeWorkspaceAgentPath,
  type WorkspaceAgentEvent,
  type WorkspaceAgentStoredSession
} from '@tylina/editor-host/workspace-agent'
import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'

const MAX_SESSION_LIST_ENTRIES = 200
const MAX_SESSION_TITLE_LENGTH = 500
const MAX_SESSION_TIMESTAMP_LENGTH = 100
const MAX_REPLAY_EVENTS = 4096
const MAX_REPLAY_TEXT_LENGTH = 4 * 1024 * 1024

export interface WorkspaceAgentReplayBuffer {
  events: WorkspaceAgentEvent[]
  textLength: number
  truncated: boolean
}

export function createWorkspaceAgentReplayBuffer(): WorkspaceAgentReplayBuffer {
  return {
    events: [],
    textLength: 0,
    truncated: false
  }
}

export function appendWorkspaceAgentReplayEvent(
  buffer: WorkspaceAgentReplayBuffer,
  event: WorkspaceAgentEvent
): void {
  buffer.events.push(event)
  buffer.textLength += measureWorkspaceAgentEventText(event)
  while (
    buffer.events.length > MAX_REPLAY_EVENTS ||
    buffer.textLength > MAX_REPLAY_TEXT_LENGTH
  ) {
    const removed = buffer.events.shift()
    if (!removed) break
    buffer.textLength -= measureWorkspaceAgentEventText(removed)
    buffer.truncated = true
  }
}

export function projectWorkspaceAgentStoredSessions({
  sessions,
  expectedCwd,
  openSessionIds
}: {
  sessions: SessionInfo[]
  expectedCwd: string
  openSessionIds: ReadonlyMap<string, string>
}): Array<WorkspaceAgentStoredSession & { cwd: string }> {
  const expectedCwdKey = createWorkspacePathKey(expectedCwd)
  const seen = new Set<string>()
  const result: Array<WorkspaceAgentStoredSession & { cwd: string }> = []
  for (const session of sessions) {
    const agentSessionId = normalizeWorkspaceAgentId(session.sessionId)
    const cwd = normalizeWorkspaceAgentPath(session.cwd)
    if (
      !agentSessionId ||
      seen.has(agentSessionId) ||
      !cwd ||
      createWorkspacePathKey(cwd) !== expectedCwdKey
    ) {
      continue
    }
    seen.add(agentSessionId)
    result.push({
      agentSessionId,
      cwd,
      title: normalizeSessionTitle(session.title),
      updatedAt: normalizeSessionTimestamp(session.updatedAt),
      localSessionId: openSessionIds.get(agentSessionId) ?? null
    })
    if (result.length >= MAX_SESSION_LIST_ENTRIES) break
  }
  return result
}

function normalizeSessionTitle(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const title = value.trim().slice(0, MAX_SESSION_TITLE_LENGTH)
  return title.length > 0 ? title : null
}

function normalizeSessionTimestamp(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_SESSION_TIMESTAMP_LENGTH ||
    !Number.isFinite(Date.parse(value))
  ) {
    return null
  }
  return value
}

function measureWorkspaceAgentEventText(event: WorkspaceAgentEvent): number {
  switch (event.type) {
    case 'message-chunk':
    case 'user-message':
      return event.text.length
    case 'session-info':
      return event.title?.length ?? 0
    case 'tool-call':
      return event.title?.length ?? 0
    case 'plan':
      return event.entries.reduce(
        (length, entry) => length + entry.content.length,
        0
      )
    case 'commands':
      return event.commands.reduce(
        (length, command) =>
          length +
          command.name.length +
          command.description.length +
          (command.inputHint?.length ?? 0),
        0
      )
    case 'permission':
      return event.title.length
    default:
      return 0
  }
}
