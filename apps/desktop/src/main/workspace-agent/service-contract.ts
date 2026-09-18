import type {
  CreateWorkspaceAgentRequest,
  WorkspaceAgentAuthenticateRequest,
  WorkspaceAgentCatalog,
  WorkspaceAgentDeleteSessionRequest,
  WorkspaceAgentListSessionsRequest,
  WorkspaceAgentListSessionsResponse,
  WorkspaceAgentPermissionResponse,
  WorkspaceAgentPromptRequest,
  WorkspaceAgentRestoreSessionRequest,
  WorkspaceAgentRestoreSessionResponse,
  WorkspaceAgentSessionDescriptor,
  WorkspaceAgentSessionRequest,
  WorkspaceAgentSetConfigOptionRequest
} from '@tylina/editor-host/workspace-agent'

export interface WorkspaceAgentOwner {
  id: number
  isDestroyed(): boolean
  send(channel: string, ...args: unknown[]): void
  once(event: 'destroyed', listener: () => void): unknown
}

export interface WorkspaceAgentService {
  listAgents(): Promise<WorkspaceAgentCatalog>
  create(
    owner: WorkspaceAgentOwner,
    request: CreateWorkspaceAgentRequest
  ): Promise<WorkspaceAgentSessionDescriptor>
  listSessions(
    owner: WorkspaceAgentOwner,
    request: WorkspaceAgentListSessionsRequest
  ): Promise<WorkspaceAgentListSessionsResponse>
  restoreSession(
    owner: WorkspaceAgentOwner,
    request: WorkspaceAgentRestoreSessionRequest
  ): Promise<WorkspaceAgentRestoreSessionResponse>
  deleteSession(
    owner: WorkspaceAgentOwner,
    request: WorkspaceAgentDeleteSessionRequest
  ): Promise<void>
  reconnect(
    owner: WorkspaceAgentOwner,
    request: WorkspaceAgentSessionRequest
  ): Promise<WorkspaceAgentSessionDescriptor>
  authenticate(
    owner: WorkspaceAgentOwner,
    request: WorkspaceAgentAuthenticateRequest
  ): Promise<void>
  prompt(
    owner: WorkspaceAgentOwner,
    request: WorkspaceAgentPromptRequest
  ): Promise<void>
  cancel(
    owner: WorkspaceAgentOwner,
    request: WorkspaceAgentSessionRequest
  ): Promise<void>
  close(
    owner: WorkspaceAgentOwner,
    request: WorkspaceAgentSessionRequest
  ): Promise<void>
  setConfigOption(
    owner: WorkspaceAgentOwner,
    request: WorkspaceAgentSetConfigOptionRequest
  ): Promise<void>
  respondPermission(
    owner: WorkspaceAgentOwner,
    request: WorkspaceAgentPermissionResponse
  ): void
  dispose(): Promise<void>
}
