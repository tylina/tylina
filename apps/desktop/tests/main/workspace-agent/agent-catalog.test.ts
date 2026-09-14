import { describe, expect, test, vi } from 'vitest'
import { resolve } from 'node:path'

import { findRepoRootPath } from '../../../../../tests/repo-root'
import {
  CODEX_AGENT_ID,
  createWorkspaceAgentCatalogService,
  resolveCodexAcpEntrypoint,
  resolveExecutableOnPath
} from '../../../src/main/workspace-agent/agent-catalog'
import type {
  ConfiguredAgentStore
} from '../../../src/main/workspace-agent/configured-agents'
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
      canExecute: async (path) => new Set([
        '/tools/codex',
        '/tools/gemini'
      ]).has(path),
      runtimeFactory
    })

    await expect(service.listAgents()).resolves.toMatchObject({
      defaultAgentId: null,
      agents: [
        {
          id: CODEX_AGENT_ID,
          source: 'detected',
          launchHint: 'codex'
        },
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
      agentId: CODEX_AGENT_ID,
      cwd: '/workspace',
      callbacks
    })
    expect(runtimeOptions.at(-1)).toMatchObject({
      executablePath: '/app/tylina',
      args: [
        '/app/resources/agents/codex-acp/dist/index.js'
      ],
      env: {
        CODEX_PATH: '/tools/codex',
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

  test('does not offer or default to Codex when no ACP Agent is installed', async () => {
    const runtimeFactory = vi.fn()
    const service = createWorkspaceAgentCatalogService({
      isPackaged: true,
      resourcesPath: '/app/resources',
      executablePath: '/app/tylina',
      clientVersion: '0.2.0',
      env: { PATH: '/tools' },
      platform: 'linux',
      canExecute: async () => false,
      runtimeFactory
    })

    await expect(service.listAgents()).resolves.toEqual({
      defaultAgentId: null,
      agents: []
    })
    await expect(service.createRuntime({
      agentId: CODEX_AGENT_ID,
      cwd: '/workspace',
      callbacks: createCallbacks()
    })).rejects.toThrow('no longer available')
    expect(runtimeFactory).not.toHaveBeenCalled()
  })

  test('resolves the packaged Codex adapter outside app.asar', () => {
    expect(resolveCodexAcpEntrypoint({
      isPackaged: true,
      resourcesPath: '/app/resources'
    })).toBe('/app/resources/agents/codex-acp/dist/index.js')
  })

  test('detects common native ACP Agents with their documented launch vectors', async () => {
    const runtime = {} as AcpRuntime
    const runtimeOptions: CreateAcpRuntimeOptions[] = []
    const service = createWorkspaceAgentCatalogService({
      isPackaged: true,
      resourcesPath: '/app/resources',
      executablePath: '/app/tylina',
      clientVersion: '0.2.0',
      env: { PATH: '/tools' },
      platform: 'linux',
      canExecute: async (path) => new Set([
        '/tools/kimi',
        '/tools/opencode',
        '/tools/claude-agent-acp',
        '/tools/copilot'
      ]).has(path),
      runtimeFactory: async (options) => {
        runtimeOptions.push(options)
        return runtime
      }
    })

    await expect(service.listAgents()).resolves.toMatchObject({
      agents: expect.arrayContaining([
        expect.objectContaining({ id: 'kimi', launchHint: 'kimi acp' }),
        expect.objectContaining({
          id: 'opencode',
          launchHint: 'opencode acp'
        }),
        expect.objectContaining({
          id: 'claude-agent',
          launchHint: 'claude-agent-acp'
        }),
        expect.objectContaining({
          id: 'github-copilot',
          launchHint: 'copilot --acp --stdio'
        })
      ])
    })

    for (const [agentId, executablePath, args] of [
      ['kimi', '/tools/kimi', ['acp']],
      ['opencode', '/tools/opencode', ['acp']],
      ['claude-agent', '/tools/claude-agent-acp', []],
      ['github-copilot', '/tools/copilot', ['--acp', '--stdio']]
    ] as const) {
      await service.createRuntime({
        agentId,
        cwd: '/workspace',
        callbacks: createCallbacks()
      })
      expect(runtimeOptions.at(-1)).toMatchObject({
        executablePath,
        args: [...args]
      })
    }
  })

  test('keeps unavailable configured Agents editable but out of the picker', async () => {
    const close = vi.fn(async () => undefined)
    const runtimeFactory = vi.fn(async () => ({
      ...({} as AcpRuntime),
      agentName: 'Private Agent',
      protocolVersion: 1,
      authMethods: [{ id: 'login', name: 'Sign in', description: null }],
      close
    }))
    const configuredAgentStore = createConfiguredAgentStore([
      {
        id: 'custom-ready',
        name: 'Private Agent',
        command: 'private-acp',
        args: ['serve']
      },
      {
        id: 'custom-missing',
        name: 'Old Agent',
        command: '/missing/old-acp',
        args: []
      }
    ])
    const service = createWorkspaceAgentCatalogService({
      isPackaged: true,
      resourcesPath: '/app/resources',
      executablePath: '/app/tylina',
      clientVersion: '0.2.0',
      env: { PATH: '/tools' },
      platform: 'linux',
      canExecute: async (path) => path === '/tools/private-acp',
      configuredAgentStore,
      testCwd: '/app/data',
      runtimeFactory
    })

    await expect(service.listAgents()).resolves.toMatchObject({
      agents: [
        {
          id: 'custom-ready',
          source: 'configured',
          launchHint: 'private-acp serve'
        }
      ]
    })
    await expect(service.listConfiguredAgents()).resolves.toEqual([
      {
        id: 'custom-ready',
        name: 'Private Agent',
        command: 'private-acp',
        args: ['serve'],
        available: true
      },
      {
        id: 'custom-missing',
        name: 'Old Agent',
        command: '/missing/old-acp',
        args: [],
        available: false
      }
    ])

    await expect(service.testAgentConnection({
      agentId: 'custom-ready'
    })).resolves.toEqual({
      agentName: 'Private Agent',
      protocolVersion: 1,
      authenticationRequired: true
    })
    expect(runtimeFactory).toHaveBeenCalledWith(expect.objectContaining({
      cwd: '/app/data',
      executablePath: '/tools/private-acp',
      args: ['serve']
    }))
    expect(close).toHaveBeenCalledOnce()
    await expect(service.testAgentConnection({
      agentId: 'custom-missing'
    })).rejects.toThrow('no longer available')
  })

  test('tests a configured executable through a real ACP stdio handshake', async () => {
    const service = createWorkspaceAgentCatalogService({
      isPackaged: false,
      resourcesPath: '',
      executablePath: process.execPath,
      clientVersion: '0.2.0',
      env: process.env,
      platform: process.platform,
      canExecute: async (path) => path === process.execPath,
      configuredAgentStore: createConfiguredAgentStore([{
        id: 'custom-fixture',
        name: 'Fixture',
        command: process.execPath,
        args: [resolve(findRepoRootPath(), 'tests/fixtures/acp-resume-agent.mjs')]
      }]),
      testCwd: process.cwd()
    })

    await expect(service.testAgentConnection({
      agentId: 'custom-fixture'
    })).resolves.toEqual({
      agentName: 'Resume Fixture',
      protocolVersion: 1,
      authenticationRequired: false
    })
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

function createConfiguredAgentStore(
  agents: Awaited<ReturnType<ConfiguredAgentStore['list']>>
): ConfiguredAgentStore {
  return {
    list: vi.fn(async () => agents),
    save: vi.fn(),
    remove: vi.fn()
  }
}
