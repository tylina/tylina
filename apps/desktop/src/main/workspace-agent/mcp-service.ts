import { Client } from '@modelcontextprotocol/client'
import {
  StdioClientTransport,
  getDefaultEnvironment
} from '@modelcontextprotocol/client/stdio'
import type {
  McpServer,
  McpServerStdio
} from '@agentclientprotocol/sdk'

import {
  normalizeWorkspaceAgentId,
  type WorkspaceAgentConfiguredMcpServer,
  type WorkspaceAgentConfiguredMcpServerInput,
  type WorkspaceAgentMcpConnectionTestResult,
  type WorkspaceAgentTestMcpServerConnectionRequest
} from '@tylina/editor-host/workspace-agent'
import type {
  ConfiguredMcpServerDefinition,
  ConfiguredMcpServerStore
} from './configured-mcp-servers'

interface ResolvedMcpServer {
  definition: ConfiguredMcpServerDefinition
  executablePath: string
}

interface McpConnectionProbeOptions {
  name: string
  executablePath: string
  args: string[]
  cwd: string
}

export interface WorkspaceAgentMcpService {
  listConfiguredServers(): Promise<WorkspaceAgentConfiguredMcpServer[]>
  saveConfiguredServer(
    input: WorkspaceAgentConfiguredMcpServerInput
  ): Promise<WorkspaceAgentConfiguredMcpServer>
  removeConfiguredServer(id: string): Promise<void>
  testServerConnection(
    request: WorkspaceAgentTestMcpServerConnectionRequest
  ): Promise<WorkspaceAgentMcpConnectionTestResult>
  createSessionServers(options: {
    cwd: string
    workspaceIdentityPath: string
    mainFilePath: string | null
  }): Promise<McpServer[]>
}

export function createWorkspaceAgentMcpService({
  configuredServerStore,
  createBuiltInServer,
  resolveExecutable,
  clientVersion,
  testCwd,
  probeConnection = (options) =>
    probeMcpServerConnection({ ...options, clientVersion })
}: {
  configuredServerStore: ConfiguredMcpServerStore
  createBuiltInServer(options: {
    cwd: string
    workspaceIdentityPath: string
    mainFilePath: string | null
  }): McpServerStdio | Promise<McpServerStdio>
  resolveExecutable(command: string): Promise<string | null>
  clientVersion: string
  testCwd: string
  probeConnection?: (
    options: McpConnectionProbeOptions
  ) => Promise<WorkspaceAgentMcpConnectionTestResult>
}): WorkspaceAgentMcpService {
  const resolveDefinitions = async (): Promise<{
    definitions: ConfiguredMcpServerDefinition[]
    resolved: ResolvedMcpServer[]
  }> => {
    const definitions = await configuredServerStore.list()
    const launches = await Promise.all(definitions.map(async (definition) => {
      const executablePath = await resolveExecutable(definition.command)
      return executablePath ? { definition, executablePath } : null
    }))
    return {
      definitions,
      resolved: launches.filter(
        (launch): launch is ResolvedMcpServer => launch !== null
      )
    }
  }

  return {
    async listConfiguredServers() {
      const { definitions, resolved } = await resolveDefinitions()
      const availableIds = new Set(
        resolved.map(({ definition }) => definition.id)
      )
      return definitions.map((definition) => ({
        ...copyDefinition(definition),
        available: availableIds.has(definition.id)
      }))
    },

    async saveConfiguredServer(input) {
      const definition = await configuredServerStore.save(input)
      const executablePath = await resolveExecutable(definition.command)
      return {
        ...copyDefinition(definition),
        available: executablePath !== null
      }
    },

    async removeConfiguredServer(id) {
      await configuredServerStore.remove(id)
    },

    async testServerConnection({ serverId }) {
      const normalizedServerId = normalizeWorkspaceAgentId(serverId)
      if (!normalizedServerId) {
        throw new Error('Invalid configured MCP server id')
      }
      const { resolved } = await resolveDefinitions()
      const launch = resolved.find(
        ({ definition }) => definition.id === normalizedServerId
      )
      if (!launch) {
        throw new Error('The selected MCP server is no longer available')
      }
      return probeConnection({
        name: launch.definition.name,
        executablePath: launch.executablePath,
        args: [...launch.definition.args],
        cwd: testCwd
      })
    },

    async createSessionServers({ cwd, workspaceIdentityPath, mainFilePath }) {
      const { resolved } = await resolveDefinitions()
      return [
        await createBuiltInServer({ cwd, workspaceIdentityPath, mainFilePath }),
        ...resolved
          .filter(({ definition }) => definition.enabled)
          .map(({ definition, executablePath }): McpServerStdio => ({
            name: definition.name,
            command: executablePath,
            args: [...definition.args],
            env: []
          }))
      ]
    }
  }
}

export async function probeMcpServerConnection({
  name,
  executablePath,
  args,
  cwd,
  clientVersion,
  timeoutMs = 10_000
}: McpConnectionProbeOptions & {
  clientVersion: string
  timeoutMs?: number
}): Promise<WorkspaceAgentMcpConnectionTestResult> {
  const client = new Client({
    name: 'Tylina',
    version: clientVersion
  })
  const transport = new StdioClientTransport({
    command: executablePath,
    args: [...args],
    cwd,
    env: getDefaultEnvironment(),
    stderr: 'ignore'
  })
  try {
    await withTimeout(
      client.connect(transport),
      timeoutMs,
      'MCP initialize timed out'
    )
    const result = await withTimeout(
      client.listTools(),
      timeoutMs,
      'MCP tools/list timed out'
    )
    return {
      serverName: normalizeServerName(
        client.getServerVersion()?.name,
        name
      ),
      toolCount: Math.min(result.tools.length, 10_000)
    }
  } finally {
    await withTimeout(
      client.close().catch(() => undefined),
      2_000,
      'MCP close timed out'
    ).catch(() => undefined)
  }
}

function normalizeServerName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, 80) : fallback
}

function copyDefinition(
  definition: ConfiguredMcpServerDefinition
): ConfiguredMcpServerDefinition {
  return {
    ...definition,
    args: [...definition.args]
  }
}

async function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  message: string
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | null = null
  const timedOut = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => reject(new Error(message)), timeoutMs)
  })
  try {
    return await Promise.race([operation, timedOut])
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}
