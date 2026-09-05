import {
  createWorkspacePathBasename,
  createWorkspacePathRelative
} from '@tylina/editor-host/workspace-path'

export const MAX_WORKSPACE_AGENT_SOURCE_CONTEXT_LENGTH = 128 * 1024

export function createWorkspaceAgentSourceContextPath({
  workspaceRootPath,
  filePath
}: {
  workspaceRootPath: string
  filePath: string
}): string {
  return createWorkspacePathRelative({
    rootPath: workspaceRootPath,
    path: filePath
  }) || createWorkspacePathBasename(filePath) || filePath
}

export function workspaceAgentLineNumberAtOffset(
  source: string,
  offset: number
): number {
  let line = 1
  for (let index = 0; index < offset; index += 1) {
    if (source.charCodeAt(index) === 10) line += 1
  }
  return line
}
