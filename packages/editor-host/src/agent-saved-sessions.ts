import type { WorkspaceAgentListSessionsResponse, WorkspaceAgentRestoreSessionResponse } from './workspace-agent'

/** Host-owned saved conversations can be read without a live model or Agent connection. */
export interface WorkspaceAgentSavedSessionsApi {
  list(request: { workspaceRootPath: string; cursor?: string | null }): Promise<WorkspaceAgentListSessionsResponse>
  open(request: { workspaceRootPath: string; agentSessionId: string }): Promise<WorkspaceAgentRestoreSessionResponse>
  remove(request: { workspaceRootPath: string; agentSessionId: string }): Promise<void>
  restoreLast(request: { workspaceRootPath: string }): Promise<WorkspaceAgentRestoreSessionResponse | null>
  remember(request: { workspaceRootPath: string; agentSessionId: string | null }): Promise<void>
}
