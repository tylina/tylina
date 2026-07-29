import { describe, expect, test, vi } from 'vitest'

import {
  registerWorkspaceAgentIpc
} from '../../../src/main/workspace-agent/ipc'
import type {
  WorkspaceAgentCatalogService
} from '../../../src/main/workspace-agent/agent-catalog'
import type {
  WorkspaceAgentMcpService
} from '../../../src/main/workspace-agent/mcp-service'
import type {
  WorkspaceAgentService
} from '../../../src/main/workspace-agent/service'
import {
  WORKSPACE_AGENT_CHANNELS
} from '../../../src/shared/workspace-agent'

describe('workspace Agent IPC', () => {
  test('exposes bounded MCP configuration management and change events', async () => {
    const handlers = new Map<string, (...args: any[]) => unknown>()
    const ipcMain = {
      handle: vi.fn((channel: string, handler: (...args: any[]) => unknown) => {
        handlers.set(channel, handler)
      })
    }
    const configured = {
      id: 'mcp-one',
      name: 'Tools',
      command: 'tools-mcp',
      args: ['--stdio'],
      enabled: true,
      available: true
    }
    const mcpService = {
      listConfiguredServers: vi.fn(async () => [configured]),
      saveConfiguredServer: vi.fn(async () => configured),
      removeConfiguredServer: vi.fn(async () => undefined),
      testServerConnection: vi.fn(async () => ({
        serverName: 'Tools',
        toolCount: 3
      }))
    } as unknown as WorkspaceAgentMcpService
    registerWorkspaceAgentIpc(
      ipcMain as never,
      {} as WorkspaceAgentService,
      {} as WorkspaceAgentCatalogService,
      mcpService
    )

    const send = vi.fn()
    const event = { sender: { send } }
    await expect(invoke(
      handlers,
      WORKSPACE_AGENT_CHANNELS.listConfiguredMcpServers,
      event
    )).resolves.toEqual([configured])
    await expect(invoke(
      handlers,
      WORKSPACE_AGENT_CHANNELS.saveConfiguredMcpServer,
      event,
      {
        id: null,
        name: 'Tools',
        command: 'tools-mcp',
        args: [],
        enabled: true
      }
    )).resolves.toEqual(configured)
    expect(send).toHaveBeenCalledWith(
      WORKSPACE_AGENT_CHANNELS.mcpServersChanged
    )

    await expect(invoke(
      handlers,
      WORKSPACE_AGENT_CHANNELS.removeConfiguredMcpServer,
      event,
      { id: configured.id }
    )).resolves.toBeUndefined()
    expect(mcpService.removeConfiguredServer)
      .toHaveBeenCalledWith(configured.id)
    expect(send).toHaveBeenCalledTimes(2)

    await expect(invoke(
      handlers,
      WORKSPACE_AGENT_CHANNELS.testMcpServerConnection,
      event,
      { serverId: configured.id }
    )).resolves.toEqual({
      serverName: 'Tools',
      toolCount: 3
    })
  })
})

function invoke(
  handlers: Map<string, (...args: any[]) => unknown>,
  channel: string,
  ...args: unknown[]
): Promise<unknown> {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`Missing IPC handler: ${channel}`)
  return Promise.resolve(handler(...args))
}
