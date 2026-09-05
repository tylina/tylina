const FOCUSED_AGENT_FLUSH_INTERVAL_MS = 100
const VISIBLE_UNFOCUSED_AGENT_FLUSH_INTERVAL_MS = 300
const HIDDEN_AGENT_FLUSH_INTERVAL_MS = 500

export function resolveWorkspaceAgentMessageFlushInterval({
  isVisible,
  hasAgentFocus
}: {
  isVisible: boolean
  hasAgentFocus: boolean
}): number {
  if (!isVisible) return HIDDEN_AGENT_FLUSH_INTERVAL_MS
  return hasAgentFocus
    ? FOCUSED_AGENT_FLUSH_INTERVAL_MS
    : VISIBLE_UNFOCUSED_AGENT_FLUSH_INTERVAL_MS
}
