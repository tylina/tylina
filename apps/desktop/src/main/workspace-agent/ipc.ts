import type { IpcMain, WebContents } from 'electron'

import {
  WORKSPACE_AGENT_CHANNELS,
  type CreateWorkspaceAgentRequest,
  type WorkspaceAgentAuthenticateRequest,
  type WorkspaceAgentConfiguredAgentInput,
  type WorkspaceAgentConfiguredMcpServerInput,
  type WorkspaceAgentDeleteSessionRequest,
  type WorkspaceAgentListSessionsRequest,
  type WorkspaceAgentPermissionResponse,
  type WorkspaceAgentPromptRequest,
  type WorkspaceAgentRemoveConfiguredAgentRequest,
  type WorkspaceAgentRemoveConfiguredMcpServerRequest,
  type WorkspaceAgentRestoreSessionRequest,
  type WorkspaceAgentSessionRequest,
  type WorkspaceAgentSetConfigOptionRequest,
  type WorkspaceAgentTestConnectionRequest,
  type WorkspaceAgentTestMcpServerConnectionRequest
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceAgentCatalogService
} from './agent-catalog'
import type { WorkspaceAgentService } from './service'
import type { WorkspaceAgentMcpService } from './mcp-service'
import type { ManagedSkillService } from '@tylina/agent-tools/managed-skills'
import type {
  ManagedSkillChooseArchiveRequest,
  ManagedSkillCommitArchiveRequest,
  ManagedSkillListRequest,
  ManagedSkillMutationRequest,
  ManagedSkillPrepareArchiveRequest,
  ManagedSkillSetEnabledRequest,
  ManagedSkillSetTrustRequest
} from '@tylina/editor-host/managed-skills'
import { chooseAndPrepareSkillArchive } from './skill-archive-selection'

export function registerWorkspaceAgentIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  service: WorkspaceAgentService,
  catalogService: WorkspaceAgentCatalogService,
  mcpService: WorkspaceAgentMcpService,
  managedSkills: ManagedSkillService,
  selectArchive: (sender: WebContents) => Promise<string | null>
): void {
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.managedSkillsList,
    (_event, request: ManagedSkillListRequest) => managedSkills.list(request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.managedSkillsReview,
    (_event, request: ManagedSkillMutationRequest) => managedSkills.review(request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.managedSkillsChoose,
    (event, request: ManagedSkillChooseArchiveRequest) =>
      chooseAndPrepareSkillArchive(request, () => selectArchive(event.sender), managedSkills)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.managedSkillsPrepare,
    (_event, request: ManagedSkillPrepareArchiveRequest) => managedSkills.prepareArchive(request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.managedSkillsCommit,
    (_event, request: ManagedSkillCommitArchiveRequest) =>
      managedSkills.commitArchive(request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.managedSkillsSetEnabled,
    (_event, request: ManagedSkillSetEnabledRequest) =>
      managedSkills.setEnabled(request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.managedSkillsSetTrust,
    (_event, request: ManagedSkillSetTrustRequest) =>
      managedSkills.setTrust(request)
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.managedSkillsRemove,
    (_event, request: ManagedSkillMutationRequest) => managedSkills.remove(request)
  )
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
    WORKSPACE_AGENT_CHANNELS.listConfiguredMcpServers,
    () => mcpService.listConfiguredServers()
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.saveConfiguredMcpServer,
    async (event, request: WorkspaceAgentConfiguredMcpServerInput) => {
      const configured = await mcpService.saveConfiguredServer(request)
      event.sender.send(WORKSPACE_AGENT_CHANNELS.mcpServersChanged)
      return configured
    }
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.removeConfiguredMcpServer,
    async (
      event,
      request: WorkspaceAgentRemoveConfiguredMcpServerRequest
    ) => {
      await mcpService.removeConfiguredServer(request.id)
      event.sender.send(WORKSPACE_AGENT_CHANNELS.mcpServersChanged)
    }
  )
  ipcMain.handle(
    WORKSPACE_AGENT_CHANNELS.testMcpServerConnection,
    (_event, request: WorkspaceAgentTestMcpServerConnectionRequest) =>
      mcpService.testServerConnection(request)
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
