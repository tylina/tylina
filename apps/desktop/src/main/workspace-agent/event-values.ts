import type { AuthMethod } from '@agentclientprotocol/sdk'

import {
  normalizeWorkspaceAgentId,
  type WorkspaceAgentSessionDescriptor
} from '@tylina/editor-host/workspace-agent'

const MAX_EVENT_TEXT_LENGTH = 64 * 1024
const MAX_EVENT_TITLE_LENGTH = 500

export function normalizeWorkspaceAgentAuthMethod(
  method: AuthMethod
): WorkspaceAgentSessionDescriptor['authMethods'] {
  const id = normalizeWorkspaceAgentId(method.id)
  return id
    ? [{
        id,
        name: method.name.slice(0, MAX_EVENT_TITLE_LENGTH),
        description: method.description?.slice(0, MAX_EVENT_TEXT_LENGTH) ?? null
      }]
    : []
}

export function normalizeWorkspaceAgentEventId(value: string): string {
  return value.slice(0, 256) || 'agent-event'
}

export function formatWorkspaceAgentError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.slice(0, 2000)
}
