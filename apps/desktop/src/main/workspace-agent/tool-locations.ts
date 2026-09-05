import type {
  ToolCallContent,
  ToolCallLocation
} from '@agentclientprotocol/sdk'

import {
  normalizeWorkspaceAgentPath,
  type WorkspaceAgentLocation
} from '@tylina/editor-host/workspace-agent'
import {
  createWorkspacePathChild,
  createWorkspacePathRelative
} from '@tylina/editor-host/workspace-path'
import {
  isCanonicalVirtualWorkspaceRelativePath
} from '@tylina/editor-host/virtual-workspace-path'

const MAX_EVENT_LOCATIONS = 40

export interface WorkspaceAgentToolLocationContext {
  cwd: string
  workspaceRootPath: string
}

export function normalizeWorkspaceAgentToolLocations(
  locations: ToolCallLocation[] | null | undefined,
  content: ToolCallContent[] | null | undefined,
  context?: WorkspaceAgentToolLocationContext
): WorkspaceAgentLocation[] | null {
  if (locations === undefined && content === undefined) return null
  const result = new Map<string, WorkspaceAgentLocation>()
  for (const location of locations ?? []) {
    const normalizedPath = normalizeWorkspaceAgentPath(location.path)
    if (!normalizedPath) continue
    const path = projectWorkspaceAgentToolLocationPath(normalizedPath, context)
    const line = Number.isSafeInteger(location.line) && (location.line ?? -1) >= 0
      ? location.line ?? null
      : null
    result.set(`${path}:${line ?? ''}`, { path, line })
    if (result.size >= MAX_EVENT_LOCATIONS) break
  }
  if (result.size < MAX_EVENT_LOCATIONS) {
    for (const item of content ?? []) {
      if (item.type !== 'diff') continue
      const normalizedPath = normalizeWorkspaceAgentPath(item.path)
      if (!normalizedPath) continue
      const path = projectWorkspaceAgentToolLocationPath(normalizedPath, context)
      result.set(`${path}:`, { path, line: null })
      if (result.size >= MAX_EVENT_LOCATIONS) break
    }
  }
  return [...result.values()]
}

function projectWorkspaceAgentToolLocationPath(
  path: string,
  context: WorkspaceAgentToolLocationContext | undefined
): string {
  if (!context) return path

  const canonicalRelativePath = createWorkspacePathRelative({
    rootPath: context.workspaceRootPath,
    path
  })
  if (canonicalRelativePath !== null) return path

  const nativeRelativePath = createWorkspacePathRelative({
    rootPath: context.cwd,
    path
  })
  if (nativeRelativePath === '') return context.workspaceRootPath
  if (nativeRelativePath !== null) {
    return createWorkspacePathChild({
      rootPath: context.workspaceRootPath,
      relativePath: nativeRelativePath
    })
  }

  if (isCanonicalVirtualWorkspaceRelativePath(path)) {
    return createWorkspacePathChild({
      rootPath: context.workspaceRootPath,
      relativePath: path
    })
  }
  return path
}
