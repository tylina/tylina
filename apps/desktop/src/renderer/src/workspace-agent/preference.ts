import { useSyncExternalStore } from 'react'

import {
  normalizeWorkspaceAgentId,
  type WorkspaceAgentCatalog
} from '../../../shared/workspace-agent'

export const PREFERRED_WORKSPACE_AGENT_STORAGE_KEY =
  'tylina.workspaceAgent.preferredAgentId'

const PREFERRED_WORKSPACE_AGENT_CHANGE_EVENT =
  'tylina:workspace-agent:preferred-agent-change'

export function usePreferredWorkspaceAgentId(): string | null {
  return useSyncExternalStore(
    subscribePreferredWorkspaceAgent,
    readPreferredWorkspaceAgentId,
    () => null
  )
}

export function readPreferredWorkspaceAgentId(): string | null {
  try {
    return normalizeWorkspaceAgentId(
      window.localStorage.getItem(PREFERRED_WORKSPACE_AGENT_STORAGE_KEY)
    )
  } catch {
    return null
  }
}

export function persistPreferredWorkspaceAgentId(
  agentId: string | null
): void {
  const normalizedAgentId = agentId === null
    ? null
    : normalizeWorkspaceAgentId(agentId)
  try {
    if (normalizedAgentId) {
      window.localStorage.setItem(
        PREFERRED_WORKSPACE_AGENT_STORAGE_KEY,
        normalizedAgentId
      )
    } else {
      window.localStorage.removeItem(PREFERRED_WORKSPACE_AGENT_STORAGE_KEY)
    }
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
  window.dispatchEvent(new Event(PREFERRED_WORKSPACE_AGENT_CHANGE_EVENT))
}

export function resolveWorkspaceAgentDefaultId(
  catalog: WorkspaceAgentCatalog | null,
  preferredAgentId: string | null
): string | null {
  if (!catalog || catalog.agents.length === 0) return null
  if (
    preferredAgentId &&
    catalog.agents.some((agent) => agent.id === preferredAgentId)
  ) {
    return preferredAgentId
  }
  if (
    catalog.agents.some((agent) => agent.id === catalog.defaultAgentId)
  ) {
    return catalog.defaultAgentId
  }
  return catalog.agents[0]?.id ?? null
}

function subscribePreferredWorkspaceAgent(
  listener: () => void
): () => void {
  const handleStorage = (event: StorageEvent): void => {
    if (event.key === PREFERRED_WORKSPACE_AGENT_STORAGE_KEY) listener()
  }
  window.addEventListener('storage', handleStorage)
  window.addEventListener(PREFERRED_WORKSPACE_AGENT_CHANGE_EVENT, listener)
  return () => {
    window.removeEventListener('storage', handleStorage)
    window.removeEventListener(PREFERRED_WORKSPACE_AGENT_CHANGE_EVENT, listener)
  }
}
