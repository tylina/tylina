import type {
  WorkspaceAgentEvent
} from '../../../shared/workspace-agent'

export type WorkspaceAgentEventPriority = 'urgent' | 'deferred'

export function resolveWorkspaceAgentEventPriority(
  events: WorkspaceAgentEvent[]
): WorkspaceAgentEventPriority {
  return events.length > 0 &&
    events.every((event) => event.type === 'message-chunk')
    ? 'deferred'
    : 'urgent'
}
