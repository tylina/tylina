import { expect, test, vi } from 'vitest'

import {
  createWorkspaceAgentCatalogService
} from '../../../src/main/workspace-agent/agent-catalog'
import type {
  ConfiguredAgentStore
} from '../../../src/main/workspace-agent/configured-agents'

const runRealInstalledAcpSmoke =
  process.env.TYLINA_REAL_INSTALLED_ACP_SMOKE === '1' ? test : test.skip

runRealInstalledAcpSmoke(
  'initializes installed Kimi, OpenCode, and Claude ACP Agents',
  async () => {
    const agents = [
      {
        id: 'installed-kimi',
        name: 'Kimi Code',
        command: 'kimi',
        args: ['acp']
      },
      {
        id: 'installed-opencode',
        name: 'OpenCode',
        command: 'opencode',
        args: ['acp']
      },
      {
        id: 'installed-claude',
        name: 'Claude Code',
        command: 'claude-agent-acp',
        args: []
      }
    ]
    const configuredAgentStore: ConfiguredAgentStore = {
      list: async () => agents,
      save: async () => {
        throw new Error('Not used by this smoke test')
      },
      remove: async () => {
        throw new Error('Not used by this smoke test')
      }
    }
    const service = createWorkspaceAgentCatalogService({
      isPackaged: false,
      resourcesPath: process.cwd(),
      clientVersion: 'test',
      env: {
        ...process.env,
        PATH: '/usr/bin:/bin'
      },
      configuredAgentStore,
      testCwd: process.cwd()
    })

    await expect(service.listAgents()).resolves.toMatchObject({
      agents: expect.arrayContaining([
        expect.objectContaining({ id: 'kimi', source: 'detected' }),
        expect.objectContaining({ id: 'opencode', source: 'detected' }),
        expect.objectContaining({ id: 'claude-agent', source: 'detected' })
      ])
    })
    await expect(service.listConfiguredAgents()).resolves.toEqual(
      agents.map((agent) => ({ ...agent, available: true }))
    )
    for (const agent of agents) {
      const result = await service.testAgentConnection({
        agentId: agent.id
      })
      expect(result.agentName.length).toBeGreaterThan(0)
      expect(result.protocolVersion).toBeGreaterThan(0)
      const runtime = await service.createRuntime({
        agentId: agent.id,
        cwd: process.cwd(),
        callbacks: {
          onUpdate: vi.fn(),
          onUnexpectedExit: vi.fn(),
          requestPermission: vi.fn(async () => ({
            outcome: { outcome: 'cancelled' as const }
          }))
        }
      })
      try {
        expect(runtime.sessionCapabilities.listSessions).toBe(true)
        expect(
          runtime.sessionCapabilities.loadSession ||
          runtime.sessionCapabilities.resumeSession
        ).toBe(true)
      } finally {
        await runtime.close()
      }
    }
  },
  90_000
)
