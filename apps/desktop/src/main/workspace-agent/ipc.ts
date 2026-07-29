import type { IpcMain, WebContents } from 'electron'

import {
  WORKSPACE_AGENT_CHANNELS,
  type CreateWorkspaceAgentRequest,
  type WorkspaceAgentAuthenticateRequest,
  type WorkspaceAgentConfiguredAgentInput,
  type WorkspaceAgentDeleteSessionRequest,
  type WorkspaceAgentListSessionsRequest,
  type WorkspaceAgentPermissionResponse,
  type WorkspaceAgentPromptRequest,
  type WorkspaceAgentRemoveConfiguredAgentRequest,
  type WorkspaceAgentRestoreSessionRequest,
  type WorkspaceAgentSessionRequest,
  type WorkspaceAgentSetConfigOptionRequest,
  type WorkspaceAgentTestConnectionRequest
} from '../../shared/workspace-agent'
import type {
  WorkspaceAgentCatalogService
} from './agent-catalog'
import type { WorkspaceAgentService } from './service'

export function registerWorkspaceAgentIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: WorkspaceAgentService,
  catalogService: WorkspaceAgentCatalogService
): void {
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.listAgents,
    () => service.listAgents()
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.listConfiguredAgents,
    () => catalogService.listConfiguredAgents()
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.saveConfiguredAgent,
    async (event, request: WorkspaceAgentConfiguredAgentInput) => {
      const configured = await catalogService.saveConfiguredAgent(request)
      event.sender.send(WORKSPACE_AGENT_CHANNELS.catalogChanged)
      return configured
    }
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.removeConfiguredAgent,
    async (event, request: WorkspaceAgentRemoveConfiguredAgentRequest) => {
      await catalogService.removeConfiguredAgent(request.id)
      event.sender.send(WORKSPACE_AGENT_CHANNELS.catalogChanged)
    }
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.testAgentConnection,
    (_event, request: WorkspaceAgentTestConnectionRequest) =>
      catalogService.testAgentConnection(request)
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
    WORKSPACE_AGENT_CHANNELS.deleteSession,
    (event, request: WorkspaceAgentDeleteSessionRequest) =>
      service.deleteSession(event.sender as WebContents, request)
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
