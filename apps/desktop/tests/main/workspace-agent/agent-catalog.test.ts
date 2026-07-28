import { describe, expect, test, vi } from 'vitest'

import {
  BUNDLED_CODEX_AGENT_ID,
  createWorkspaceAgentCatalogService,
  resolveExecutableOnPath
} from '../../../src/main/workspace-agent/agent-catalog'
import type {
  AcpRuntime,
  AcpRuntimeCallbacks,
  CreateAcpRuntimeOptions
} from '../../../src/main/workspace-agent/acp-runtime'

describe('workspace Agent catalog', () => {
  test('resolves POSIX commands by inspecting PATH without launching them', async () => {
    const inspected: string[] = []
    const resolved = await resolveExecutableOnPath('gemini', {
      env: { PATH: '/usr/local/bin:/opt/agents/bin' },
      platform: 'linux',
      canExecute: async (path) => {
        inspected.push(path)
        return path === '/opt/agents/bin/gemini'
      }
    })

    expect(resolved).toBe('/opt/agents/bin/gemini')
    expect(inspected).toEqual([
      '/usr/local/bin/gemini',
      '/opt/agents/bin/gemini'
    ])
  })

  test('uses Windows Path and PATHEXT semantics without shell parsing', async () => {
    const inspected: string[] = []
    const resolved = await resolveExecutableOnPath('copilot', {
      env: {
        Path: '"C:\\Program Files\\Agents";C:\\Tools',
        PATHEXT: '.EXE;.CMD'
      },
      platform: 'win32',
      canExecute: async (path) => {
        inspected.push(path)
        return path === 'C:\\Tools\\copilot.CMD'
      }
    })

    expect(resolved).toBe('C:\\Tools\\copilot.CMD')
    expect(inspected).toContain('C:\\Program Files\\Agents\\copilot.EXE')
    expect(inspected).toContain('C:\\Tools\\copilot.CMD')
  })

  test('lists only runnable adapters and launches the selected adapter', async () => {
    const runtime = {} as AcpRuntime
    const runtimeOptions: CreateAcpRuntimeOptions[] = []
    const runtimeFactory = vi.fn(async (options: CreateAcpRuntimeOptions) => {
      runtimeOptions.push(options)
      return runtime
    })
    const callbacks = createCallbacks()
    const service = createWorkspaceAgentCatalogService({
      isPackaged: true,
      resourcesPath: '/app/resources',
      executablePath: '/app/tylina',
      clientVersion: '0.2.0',
      env: {
        PATH: '/tools',
        INITIAL_AGENT_MODE: 'plan'
      },
      platform: 'linux',
      canExecute: async (path) => path === '/tools/gemini',
      runtimeFactory
    })

    await expect(service.listAgents()).resolves.toMatchObject({
      defaultAgentId: BUNDLED_CODEX_AGENT_ID,
      agents: [
        { id: BUNDLED_CODEX_AGENT_ID, source: 'bundled' },
        {
          id: 'gemini',
          source: 'detected',
          launchHint: 'gemini --acp'
        }
      ]
    })

    await expect(service.createRuntime({
      agentId: 'gemini',
      cwd: '/workspace',
      callbacks
    })).resolves.toBe(runtime)
    expect(runtimeOptions.at(-1)).toMatchObject({
      cwd: '/workspace',
      executablePath: '/tools/gemini',
      args: ['--acp'],
      fallbackAgentName: 'Gemini CLI'
    })
    expect(runtimeOptions.at(-1)?.env?.ELECTRON_RUN_AS_NODE).toBeUndefined()

    await service.createRuntime({
      agentId: BUNDLED_CODEX_AGENT_ID,
      cwd: '/workspace',
      callbacks
    })
    expect(runtimeOptions.at(-1)).toMatchObject({
      executablePath: '/app/tylina',
      args: [
        '/app/resources/app.asar.unpacked/node_modules/' +
          '@agentclientprotocol/codex-acp/dist/index.js'
      ],
      env: {
        ELECTRON_RUN_AS_NODE: '1',
        INITIAL_AGENT_MODE: 'plan'
      }
    })

    await expect(service.createRuntime({
      agentId: 'missing',
      cwd: '/workspace',
      callbacks
    })).rejects.toThrow('no longer available')
    expect(runtimeFactory).toHaveBeenCalledTimes(2)
  })
})

function createCallbacks(): AcpRuntimeCallbacks {
  return {
    onUpdate: vi.fn(),
    onUnexpectedExit: vi.fn(),
    requestPermission: vi.fn(async () => ({
      outcome: { outcome: 'cancelled' as const }
    }))
  }
}
