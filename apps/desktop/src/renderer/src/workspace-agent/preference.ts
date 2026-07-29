import { useSyncExternalStore } from 'react'

import {
  normalizeWorkspaceAgentId,
  type WorkspaceAgentCatalog,
  type WorkspaceAgentSessionConfigOption
} from '../../../shared/workspace-agent'

export const PREFERRED_WORKSPACE_AGENT_STORAGE_KEY =
  'tylina.workspaceAgent.preferredAgentId'

const PREFERRED_WORKSPACE_AGENT_CHANGE_EVENT =
  'tylina:workspace-agent:preferred-agent-change'

export const WORKSPACE_AGENT_CONFIG_STORAGE_KEY =
  'tylina.workspaceAgent.configPreferences.v1'

export type WorkspaceAgentConfigPreferenceValue = string | boolean
export type WorkspaceAgentConfigPreferences =
  Record<string, WorkspaceAgentConfigPreferenceValue>

interface StoredWorkspaceAgentConfigPreferences {
  [agentId: string]: WorkspaceAgentConfigPreferences
}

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

export function readWorkspaceAgentConfigPreferences(
  agentId: string
): WorkspaceAgentConfigPreferences {
  const normalizedAgentId = normalizeWorkspaceAgentId(agentId)
  if (!normalizedAgentId) return {}
  const stored = readStoredWorkspaceAgentConfigPreferences()
  return { ...(stored[normalizedAgentId] ?? {}) }
}

export function persistWorkspaceAgentConfigPreference(
  agentId: string,
  configId: string,
  value: WorkspaceAgentConfigPreferenceValue
): void {
  const normalizedAgentId = normalizeWorkspaceAgentId(agentId)
  const normalizedConfigId = normalizeWorkspaceAgentId(configId)
  if (
    !normalizedAgentId ||
    !normalizedConfigId ||
    (
      typeof value === 'string' &&
      (value.length === 0 || value.length > 512)
    )
  ) {
    return
  }
  const stored = readStoredWorkspaceAgentConfigPreferences()
  stored[normalizedAgentId] = {
    ...(stored[normalizedAgentId] ?? {}),
    [normalizedConfigId]: value
  }
  try {
    window.localStorage.setItem(
      WORKSPACE_AGENT_CONFIG_STORAGE_KEY,
      JSON.stringify(stored)
    )
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}

export function resolveWorkspaceAgentConfigPreferences(
  options: WorkspaceAgentSessionConfigOption[],
  preferences: WorkspaceAgentConfigPreferences
): Array<{ configId: string; value: WorkspaceAgentConfigPreferenceValue }> {
  const changes: Array<{
    configId: string
    value: WorkspaceAgentConfigPreferenceValue
  }> = []
  for (const option of options) {
    const value = preferences[option.id]
    if (value === undefined || value === option.currentValue) continue
    if (option.type === 'boolean') {
      if (typeof value === 'boolean') {
        changes.push({ configId: option.id, value })
      }
      continue
    }
    if (
      typeof value === 'string' &&
      option.options.some((item) =>
        item.type === 'option'
          ? item.value === value
          : item.options.some((candidate) => candidate.value === value)
      )
    ) {
      changes.push({ configId: option.id, value })
    }
  }
  return changes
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

function readStoredWorkspaceAgentConfigPreferences():
  StoredWorkspaceAgentConfigPreferences {
  try {
    const value = JSON.parse(
      window.localStorage.getItem(WORKSPACE_AGENT_CONFIG_STORAGE_KEY) ?? '{}'
    ) as unknown
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    const result: StoredWorkspaceAgentConfigPreferences = {}
    for (const [agentId, preferences] of Object.entries(value)) {
      const normalizedAgentId = normalizeWorkspaceAgentId(agentId)
      if (
        !normalizedAgentId ||
        !preferences ||
        typeof preferences !== 'object' ||
        Array.isArray(preferences)
      ) {
        continue
      }
      const normalizedPreferences: WorkspaceAgentConfigPreferences = {}
      for (const [configId, preference] of Object.entries(preferences)) {
        const normalizedConfigId = normalizeWorkspaceAgentId(configId)
        if (
          normalizedConfigId &&
          (
            typeof preference === 'boolean' ||
            (
              typeof preference === 'string' &&
              preference.length > 0 &&
              preference.length <= 512
            )
          )
        ) {
          normalizedPreferences[normalizedConfigId] = preference
        }
      }
      result[normalizedAgentId] = normalizedPreferences
    }
    return result
  } catch {
    return {}
  }
}
