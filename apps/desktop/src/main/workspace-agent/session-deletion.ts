import { normalizeWorkspaceAgentId } from '@tylina/editor-host/workspace-agent'

export async function deleteListedWorkspaceAgentSession({
  sourceSessionId,
  requestedAgentSessionId,
  canDelete,
  hasListedSession,
  isOpen,
  pendingDeletions,
  deleteSession
}: {
  sourceSessionId: string
  requestedAgentSessionId: unknown
  canDelete: boolean
  hasListedSession(agentSessionId: string): boolean
  isOpen(agentSessionId: string): boolean
  pendingDeletions: Set<string>
  deleteSession(agentSessionId: string): Promise<void>
}): Promise<void> {
  if (!canDelete) {
    throw new Error('ACP agent does not support deleting sessions')
  }
  const agentSessionId = normalizeWorkspaceAgentId(requestedAgentSessionId)
  if (!agentSessionId || !hasListedSession(agentSessionId)) {
    throw new Error('ACP session is not available in the current list')
  }
  if (isOpen(agentSessionId)) {
    throw new Error('Close the conversation before deleting it')
  }
  const deletionKey = `${sourceSessionId}\u0000${agentSessionId}`
  if (pendingDeletions.has(deletionKey)) {
    throw new Error('ACP session is already being deleted')
  }
  pendingDeletions.add(deletionKey)
  try {
    await deleteSession(agentSessionId)
  } finally {
    pendingDeletions.delete(deletionKey)
  }
}
