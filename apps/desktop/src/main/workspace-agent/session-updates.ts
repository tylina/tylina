import type { SessionUpdate } from '@agentclientprotocol/sdk'

import type {
  WorkspaceAgentCommand,
  WorkspaceAgentEvent,
  WorkspaceAgentSessionConfigOption,
  WorkspaceAgentUsage
} from '@tylina/editor-host/workspace-agent'
import {
  projectWorkspaceAgentCommands
} from './commands'
import {
  projectWorkspaceAgentConfigOptions
} from './config-options'
import {
  normalizeWorkspaceAgentEventId
} from './event-values'
import {
  normalizeWorkspaceAgentToolLocations,
  type WorkspaceAgentToolLocationContext
} from './tool-locations'
import {
  projectWorkspaceAgentToolDetails
} from './tool-details'
import {
  projectWorkspaceAgentToolReceipt
} from './tool-receipt'
import {
  projectWorkspaceAgentUsage
} from './usage'

const MAX_EVENT_TEXT_LENGTH = 64 * 1024
const MAX_EVENT_TITLE_LENGTH = 500
const MAX_EVENT_PLAN_ENTRIES = 200

export type WorkspaceAgentEventPayload =
  WorkspaceAgentEvent extends infer Event
    ? Event extends WorkspaceAgentEvent
      ? Omit<Event, 'sessionId' | 'sequence'>
      : never
    : never

export interface WorkspaceAgentSessionUpdateTarget {
  send(event: WorkspaceAgentEventPayload): void
  setTitle(title: string | null): void
  setConfigOptions(options: WorkspaceAgentSessionConfigOption[]): void
  setCommands(commands: WorkspaceAgentCommand[]): void
  setUsage(usage: WorkspaceAgentUsage): void
}

export function handleWorkspaceAgentSessionUpdate(
  update: SessionUpdate,
  target: WorkspaceAgentSessionUpdateTarget,
  toolLocationContext?: WorkspaceAgentToolLocationContext
): void {
  switch (update.sessionUpdate) {
    case 'user_message_chunk':
    case 'agent_message_chunk':
    case 'agent_thought_chunk':
      if (update.content.type !== 'text' || update.content.text.length === 0) return
      target.send({
        type: 'message-chunk',
        role: update.sessionUpdate === 'user_message_chunk'
          ? 'user'
          : update.sessionUpdate === 'agent_message_chunk'
            ? 'agent'
            : 'thought',
        messageId: update.messageId ?? null,
        text: update.content.text.slice(0, MAX_EVENT_TEXT_LENGTH)
      })
      return
    case 'tool_call':
    case 'tool_call_update':
      {
        const receipt = projectWorkspaceAgentToolReceipt(update)
        target.send({
          type: 'tool-call',
          toolCallId: normalizeWorkspaceAgentEventId(update.toolCallId),
          title: update.title?.slice(0, MAX_EVENT_TITLE_LENGTH) ?? null,
          kind: update.kind ?? null,
          status: update.status ?? null,
          locations: normalizeWorkspaceAgentToolLocations(
            update.locations,
            update.content,
            toolLocationContext
          ),
          details: projectWorkspaceAgentToolDetails(update),
          ...(receipt ? { receipt } : {})
        })
      }
      return
    case 'plan':
      target.send({
        type: 'plan',
        entries: update.entries.slice(0, MAX_EVENT_PLAN_ENTRIES).map((entry) => ({
          content: entry.content.slice(0, MAX_EVENT_TEXT_LENGTH),
          priority: entry.priority,
          status: entry.status
        }))
      })
      return
    case 'session_info_update':
      if (update.title !== undefined) {
        target.setTitle(
          update.title?.slice(0, MAX_EVENT_TITLE_LENGTH) ?? null
        )
      }
      return
    case 'config_option_update':
      target.setConfigOptions(
        projectWorkspaceAgentConfigOptions(update.configOptions)
      )
      return
    case 'available_commands_update':
      target.setCommands(
        projectWorkspaceAgentCommands(update.availableCommands)
      )
      return
    case 'usage_update':
      {
        const usage = projectWorkspaceAgentUsage(update)
        if (usage) target.setUsage(usage)
      }
      return
    default:
      return
  }
}
