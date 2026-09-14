import type { McpServerStdio } from '@agentclientprotocol/sdk'
import { resolve } from 'node:path'
import { describe, expect, test, vi } from 'vitest'

import { findRepoRootPath } from '../../../../../tests/repo-root'
import {
  createWorkspaceAgentMcpService,
  probeMcpServerConnection
} from '../../../src/main/workspace-agent/mcp-service'
import type {
  ConfiguredMcpServerDefinition,
  ConfiguredMcpServerStore
} from '../../../src/main/workspace-agent/configured-mcp-servers'

describe('workspace Agent MCP service', () => {
  test('lists unavailable servers without launching them', async () => {
    const definitions = [
      createDefinition({
        id: 'available',
        name: 'Available tools',
        command: 'available-mcp',
        enabled: true
      }),
      createDefinition({
        id: 'missing',
        name: 'Missing tools',
        command: 'missing-mcp',
        enabled: false
      })
    ]
    const service = createService({
      definitions,
      resolvedCommands: new Map([['available-mcp', '/tools/available-mcp']])
    })

    await expect(service.listConfiguredServers()).resolves.toEqual([
      { ...definitions[0], available: true },
      { ...definitions[1], available: false }
    ])
  })

  test('snapshots only enabled and available servers after the built-in server', async () => {
    const definitions = [
      createDefinition({
        id: 'enabled',
        name: 'Diagram tools',
        command: 'diagram-mcp',
        args: ['--stdio'],
        enabled: true
      }),
      createDefinition({
        id: 'disabled',
        name: 'Disabled tools',
        command: 'disabled-mcp',
        enabled: false
      }),
      createDefinition({
        id: 'missing',
        name: 'Missing tools',
        command: 'missing-mcp',
        enabled: true
      })
    ]
    const service = createService({
      definitions,
      resolvedCommands: new Map([
        ['diagram-mcp', '/tools/diagram-mcp'],
        ['disabled-mcp', '/tools/disabled-mcp']
      ])
    })

    const servers = await service.createSessionServers({
      cwd: '/workspace',
      workspaceIdentityPath: '/drafts/paper',
      mainFilePath: '/workspace/main.typ'
    })
    expect(servers).toEqual([
      {
        name: 'Tylina',
        command: '/app/tylina',
        args: ['tylina-mcp.js'],
        env: []
      },
      {
        name: 'Diagram tools',
        command: '/tools/diagram-mcp',
        args: ['--stdio'],
        env: []
      }
    ])

    definitions[0]!.args.push('--changed-later')
    expect((servers[1] as McpServerStdio).args).toEqual(['--stdio'])
  })

  test('tests a stored server without enabling or adding it to a session', async () => {
    const definition = createDefinition({
      id: 'disabled',
      name: 'Local tools',
      command: 'local-mcp',
      args: ['serve'],
      enabled: false
    })
    const probeConnection = vi.fn(async () => ({
      serverName: 'Local MCP',
      toolCount: 4
    }))
    const service = createService({
      definitions: [definition],
      resolvedCommands: new Map([['local-mcp', '/tools/local-mcp']]),
      probeConnection
    })

    await expect(service.testServerConnection({
      serverId: 'disabled'
    })).resolves.toEqual({
      serverName: 'Local MCP',
      toolCount: 4
    })
    expect(probeConnection).toHaveBeenCalledWith({
      name: 'Local tools',
      executablePath: '/tools/local-mcp',
      args: ['serve'],
      cwd: '/settings'
    })
    await expect(service.createSessionServers({
      cwd: '/workspace',
      workspaceIdentityPath: '/workspace',
      mainFilePath: null
    })).resolves.toHaveLength(1)
    await expect(service.testServerConnection({
      serverId: ''
    })).rejects.toThrow('Invalid')
  })

  test('performs a real MCP initialize and tools/list probe', async () => {
    const fixturePath = resolve(findRepoRootPath(), 'tests/fixtures/mcp-tool-server.mjs')
    await expect(probeMcpServerConnection({
      name: 'Fallback fixture',
      executablePath: process.execPath,
      args: [fixturePath],
      cwd: process.cwd(),
      clientVersion: '0.2.0',
      timeoutMs: 5_000
    })).resolves.toEqual({
      serverName: 'Tylina MCP fixture',
      toolCount: 1
    })
  })
})

function createService({
  definitions,
  resolvedCommands,
  probeConnection = vi.fn(async ({ name }: { name: string }) => ({
    serverName: name,
    toolCount: 0
  }))
}: {
  definitions: ConfiguredMcpServerDefinition[]
  resolvedCommands: Map<string, string>
  probeConnection?: (options: {
    name: string
    executablePath: string
    args: string[]
    cwd: string
  }) => Promise<{ serverName: string; toolCount: number }>
}) {
  return createWorkspaceAgentMcpService({
    configuredServerStore: createStore(definitions),
    createBuiltInServer: (): McpServerStdio => ({
      name: 'Tylina',
      command: '/app/tylina',
      args: ['tylina-mcp.js'],
      env: []
    }),
    resolveExecutable: async (command) =>
      resolvedCommands.get(command) ?? null,
    clientVersion: '0.2.0',
    testCwd: '/settings',
    probeConnection
  })
}

function createDefinition(
  overrides: Partial<ConfiguredMcpServerDefinition> = {}
): ConfiguredMcpServerDefinition {
  return {
    id: 'mcp-1',
    name: 'Tools',
    command: 'tools-mcp',
    args: [],
    enabled: true,
    ...overrides
  }
}

function createStore(
  definitions: ConfiguredMcpServerDefinition[]
): ConfiguredMcpServerStore {
  return {
    list: vi.fn(async () => definitions.map((definition) => ({
      ...definition,
      args: [...definition.args]
    }))),
    save: vi.fn(async (input) => ({
      id: input.id ?? 'created',
      name: input.name,
      command: input.command,
      args: [...input.args],
      enabled: input.enabled
    })),
    remove: vi.fn(async () => undefined)
  }
}
