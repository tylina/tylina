import type { IpcMain, WebContents } from 'electron'

import {
  WORKSPACE_AGENT_CHANNELS,
  type CreateWorkspaceAgentRequest,
  type WorkspaceAgentAuthenticateRequest,
  type WorkspaceAgentListSessionsRequest,
  type WorkspaceAgentPermissionResponse,
  type WorkspaceAgentPromptRequest,
  type WorkspaceAgentRestoreSessionRequest,
  type WorkspaceAgentSessionRequest,
  type WorkspaceAgentSetConfigOptionRequest
} from '../../shared/workspace-agent'
import type { WorkspaceAgentService } from './service'

export function registerWorkspaceAgentIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: WorkspaceAgentService
): void {
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.listAgents,
    () => service.listAgents()
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.create,
    (event, request: CreateWorkspaceAgentRequest) =>
      service.create(event.sender as WebContents, request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.listSessions,
    (event, request: WorkspaceAgentListSessionsRequest) =>
      service.listSessions(event.sender as WebContents, request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.restoreSession,
    (event, request: WorkspaceAgentRestoreSessionRequest) =>
      service.restoreSession(event.sender as WebContents, request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.reconnect,
    (event, request: WorkspaceAgentSessionRequest) =>
      service.reconnect(event.sender as WebContents, request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.authenticate,
    (event, request: WorkspaceAgentAuthenticateRequest) =>
      service.authenticate(event.sender as WebContents, request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.prompt,
    (event, request: WorkspaceAgentPromptRequest) =>
      service.prompt(event.sender as WebContents, request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.cancel,
    (event, request: WorkspaceAgentSessionRequest) =>
      service.cancel(event.sender as WebContents, request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.close,
    (event, request: WorkspaceAgentSessionRequest) =>
      service.close(event.sender as WebContents, request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.setConfigOption,
    (event, request: WorkspaceAgentSetConfigOptionRequest) =>
      service.setConfigOption(event.sender as WebContents, request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.respondPermission,
    (event, request: WorkspaceAgentPermissionResponse) => {
      service.respondPermission(event.sender as WebContents, request)
    }
  )
}
