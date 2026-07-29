import type {
  ToolCallContent,
  ToolCallLocation
} from '@agentclientprotocol/sdk'

import {
  normalizeWorkspaceAgentPath,
  type WorkspaceAgentLocation
} from '../../shared/workspace-agent'

const MAX_EVENT_LOCATIONS = 40

export function normalizeWorkspaceAgentToolLocations(
  locations: ToolCallLocation[] | null | undefined,
  content: ToolCallContent[] | null | undefined
): WorkspaceAgentLocation[] | null {
  if (locations === undefined && content === undefined) return null
  const result = new Map<string, WorkspaceAgentLocation>()
  for (const location of locations ?? []) {
    const path = normalizeWorkspaceAgentPath(location.path)
    if (!path) continue
    const line = Number.isSafeInteger(location.line) && (location.line ?? -1) >= 0
      ? location.line ?? null
      : null
    result.set(`${path}:${line ?? ''}`, { path, line })
    if (result.size >= MAX_EVENT_LOCATIONS) break
  }
  if (result.size < MAX_EVENT_LOCATIONS) {
    for (const item of content ?? []) {
      if (item.type !== 'diff') continue
      const path = normalizeWorkspaceAgentPath(item.path)
      if (!path) continue
      result.set(`${path}:`, { path, line: null })
      if (result.size >= MAX_EVENT_LOCATIONS) break
    }
  }
  return [...result.values()]
}
