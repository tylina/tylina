import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

import {
  normalizeWorkspaceAgentConfiguredMcpServerInput,
  normalizeWorkspaceAgentId,
  type WorkspaceAgentConfiguredMcpServerInput
} from '@tylina/editor-host/workspace-agent'
import { writeAtomicTextFile } from '../workspace-persistence/atomic-file'

export interface ConfiguredMcpServerDefinition {
  id: string
  name: string
  command: string
  args: string[]
  enabled: boolean
}

export interface ConfiguredMcpServerStore {
  list(): Promise<ConfiguredMcpServerDefinition[]>
  save(
    input: WorkspaceAgentConfiguredMcpServerInput
  ): Promise<ConfiguredMcpServerDefinition>
  remove(id: string): Promise<void>
}

interface PersistedConfiguredMcpServers {
  version: 1
  servers: ConfiguredMcpServerDefinition[]
}

export function createConfiguredMcpServerStore({
  filePath,
  createId = () => `mcp-${randomUUID()}`
}: {
  filePath: string
  createId?: () => string
}): ConfiguredMcpServerStore {
  let mutationTail = Promise.resolve()

  const readDefinitions = async (): Promise<ConfiguredMcpServerDefinition[]> => {
    const contents = await readFile(filePath, 'utf8').catch((error) => {
      if (isNodeErrorCode(error, 'ENOENT')) return null
      throw error
    })
    if (contents === null) return []
    const parsed = parsePersistedConfiguredMcpServers(contents)
    if (!parsed) throw new Error('Invalid configured MCP server file')
    return parsed.servers
  }

  const writeDefinitions = async (
    servers: ConfiguredMcpServerDefinition[]
  ): Promise<void> => {
    const file: PersistedConfiguredMcpServers = {
      version: 1,
      servers
    }
    await writeAtomicTextFile(
      filePath,
      `${JSON.stringify(file, null, 2)}\n`
    )
  }

  const mutate = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = mutationTail.then(operation)
    mutationTail = result.then(() => undefined, () => undefined)
    return result
  }

  return {
    async list() {
      await mutationTail
      return copyDefinitions(await readDefinitions())
    },

    save(input) {
      return mutate(async () => {
        const normalized =
          normalizeWorkspaceAgentConfiguredMcpServerInput(input)
        if (!normalized || !isDirectExecutableReference(normalized.command)) {
          throw new Error('Invalid configured MCP server executable or arguments')
        }
        if (isReservedName(normalized.name)) {
          throw new Error('The MCP server name Tylina is reserved')
        }
        const servers = await readDefinitions()
        const duplicate = servers.find((server) =>
          server.id !== normalized.id &&
          server.name.toLowerCase() ===
            normalized.name.toLowerCase()
        )
        if (duplicate) {
          throw new Error('A configured MCP server already uses this name')
        }
        const id = normalized.id ?? createUniqueId(servers, createId)
        const definition: ConfiguredMcpServerDefinition = {
          id,
          name: normalized.name,
          command: normalized.command,
          args: [...normalized.args],
          enabled: normalized.enabled
        }
        if (normalized.id) {
          const index = servers.findIndex(
            (server) => server.id === normalized.id
          )
          if (index < 0) {
            throw new Error('The configured MCP server no longer exists')
          }
          servers[index] = definition
        } else {
          servers.push(definition)
        }
        await writeDefinitions(servers)
        return copyDefinition(definition)
      })
    },

    remove(id) {
      return mutate(async () => {
        const normalizedId = normalizeWorkspaceAgentId(id)
        if (!normalizedId) throw new Error('Invalid configured MCP server id')
        const servers = await readDefinitions()
        const next = servers.filter((server) => server.id !== normalizedId)
        if (next.length === servers.length) {
          throw new Error('The configured MCP server no longer exists')
        }
        await writeDefinitions(next)
      })
    }
  }
}

function parsePersistedConfiguredMcpServers(
  contents: string
): PersistedConfiguredMcpServers | null {
  let value: unknown
  try {
    value = JSON.parse(contents)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') return null
  const candidate = value as {
    version?: unknown
    servers?: unknown
  }
  if (candidate.version !== 1 || !Array.isArray(candidate.servers)) return null
  const servers: ConfiguredMcpServerDefinition[] = []
  const seen = new Set<string>()
  const seenNames = new Set<string>()
  for (const valueServer of candidate.servers) {
    const normalized = normalizeWorkspaceAgentConfiguredMcpServerInput(
      valueServer && typeof valueServer === 'object'
        ? { ...valueServer, id: (valueServer as { id?: unknown }).id }
        : valueServer
    )
    const normalizedName = normalized?.name.toLowerCase()
    if (
      !normalized?.id ||
      seen.has(normalized.id) ||
      !normalizedName ||
      seenNames.has(normalizedName) ||
      isReservedName(normalized.name) ||
      !isDirectExecutableReference(normalized.command)
    ) {
      return null
    }
    seen.add(normalized.id)
    seenNames.add(normalizedName)
    servers.push({
      id: normalized.id,
      name: normalized.name,
      command: normalized.command,
      args: [...normalized.args],
      enabled: normalized.enabled
    })
  }
  return { version: 1, servers }
}

function createUniqueId(
  servers: ConfiguredMcpServerDefinition[],
  createId: () => string
): string {
  const existing = new Set(servers.map((server) => server.id))
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const id = normalizeWorkspaceAgentId(createId())
    if (id && !existing.has(id)) return id
  }
  throw new Error('Unable to create a configured MCP server id')
}

function isDirectExecutableReference(command: string): boolean {
  if (isAbsolute(command)) return true
  return [...command].every((character) => character.trim().length > 0)
}

function isReservedName(name: string): boolean {
  return name.toLowerCase() === 'tylina'
}

function copyDefinitions(
  servers: ConfiguredMcpServerDefinition[]
): ConfiguredMcpServerDefinition[] {
  return servers.map(copyDefinition)
}

function copyDefinition(
  server: ConfiguredMcpServerDefinition
): ConfiguredMcpServerDefinition {
  return {
    ...server,
    args: [...server.args]
  }
}

function isNodeErrorCode(error: unknown, code: string): boolean {
  return Boolean(
    error &&
    typeof error === 'object' &&
    'code' in error &&
    error.code === code
  )
}
