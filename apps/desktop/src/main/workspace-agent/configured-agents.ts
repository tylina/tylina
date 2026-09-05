import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

import {
  normalizeWorkspaceAgentConfiguredAgentInput,
  normalizeWorkspaceAgentId,
  type WorkspaceAgentConfiguredAgentInput
} from '@tylina/editor-host/workspace-agent'
import {
  writeAtomicTextFile
} from '../workspace-persistence/atomic-file'

export interface ConfiguredAgentDefinition {
  id: string
  name: string
  command: string
  args: string[]
}

export interface ConfiguredAgentStore {
  list(): Promise<ConfiguredAgentDefinition[]>
  save(
    input: WorkspaceAgentConfiguredAgentInput
  ): Promise<ConfiguredAgentDefinition>
  remove(id: string): Promise<void>
}

interface PersistedConfiguredAgents {
  version: 1
  agents: ConfiguredAgentDefinition[]
}

export function createConfiguredAgentStore({
  filePath,
  createId = () => `configured-${randomUUID()}`
}: {
  filePath: string
  createId?: () => string
}): ConfiguredAgentStore {
  let mutationTail = Promise.resolve()

  const readDefinitions = async (): Promise<ConfiguredAgentDefinition[]> => {
    const contents = await readFile(filePath, 'utf8').catch((error) => {
      if (isNodeErrorCode(error, 'ENOENT')) return null
      throw error
    })
    if (contents === null) return []
    const parsed = parsePersistedConfiguredAgents(contents)
    if (!parsed) throw new Error('Invalid configured ACP Agent file')
    return parsed.agents
  }

  const writeDefinitions = async (
    agents: ConfiguredAgentDefinition[]
  ): Promise<void> => {
    const file: PersistedConfiguredAgents = {
      version: 1,
      agents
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
      return copyConfiguredAgentDefinitions(await readDefinitions())
    },

    save(input) {
      return mutate(async () => {
        const normalized =
          normalizeWorkspaceAgentConfiguredAgentInput(input)
        if (!normalized || !isDirectExecutableReference(normalized.command)) {
          throw new Error('Invalid configured ACP Agent executable or arguments')
        }
        const agents = await readDefinitions()
        const duplicate = agents.find((agent) =>
          agent.id !== normalized.id &&
          agent.name.toLocaleLowerCase() ===
            normalized.name.toLocaleLowerCase()
        )
        if (duplicate) {
          throw new Error('A configured ACP Agent already uses this name')
        }
        const id = normalized.id ?? createUniqueAgentId(agents, createId)
        const definition: ConfiguredAgentDefinition = {
          id,
          name: normalized.name,
          command: normalized.command,
          args: [...normalized.args]
        }
        if (normalized.id) {
          const index = agents.findIndex((agent) => agent.id === normalized.id)
          if (index < 0) {
            throw new Error('The configured ACP Agent no longer exists')
          }
          agents[index] = definition
        } else {
          agents.push(definition)
        }
        await writeDefinitions(agents)
        return copyConfiguredAgentDefinition(definition)
      })
    },

    remove(id) {
      return mutate(async () => {
        const normalizedId = normalizeWorkspaceAgentId(id)
        if (!normalizedId) {
          throw new Error('Invalid configured ACP Agent id')
        }
        const agents = await readDefinitions()
        const next = agents.filter((agent) => agent.id !== normalizedId)
        if (next.length === agents.length) {
          throw new Error('The configured ACP Agent no longer exists')
        }
        await writeDefinitions(next)
      })
    }
  }
}

function parsePersistedConfiguredAgents(
  contents: string
): PersistedConfiguredAgents | null {
  let value: unknown
  try {
    value = JSON.parse(contents)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') return null
  const candidate = value as {
    version?: unknown
    agents?: unknown
  }
  if (candidate.version !== 1 || !Array.isArray(candidate.agents)) return null
  const agents: ConfiguredAgentDefinition[] = []
  const seen = new Set<string>()
  for (const valueAgent of candidate.agents) {
    const normalized = normalizeWorkspaceAgentConfiguredAgentInput(
      valueAgent && typeof valueAgent === 'object'
        ? { ...valueAgent, id: (valueAgent as { id?: unknown }).id }
        : valueAgent
    )
    if (!normalized?.id || seen.has(normalized.id)) return null
    seen.add(normalized.id)
    agents.push({
      id: normalized.id,
      name: normalized.name,
      command: normalized.command,
      args: [...normalized.args]
    })
  }
  return { version: 1, agents }
}

function createUniqueAgentId(
  agents: ConfiguredAgentDefinition[],
  createId: () => string
): string {
  const existing = new Set(agents.map((agent) => agent.id))
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const id = normalizeWorkspaceAgentId(createId())
    if (id && !existing.has(id)) return id
  }
  throw new Error('Unable to create a configured ACP Agent id')
}

function isDirectExecutableReference(command: string): boolean {
  if (isAbsolute(command)) return true
  return [...command].every((character) => character.trim().length > 0)
}

function copyConfiguredAgentDefinitions(
  agents: ConfiguredAgentDefinition[]
): ConfiguredAgentDefinition[] {
  return agents.map(copyConfiguredAgentDefinition)
}

function copyConfiguredAgentDefinition(
  agent: ConfiguredAgentDefinition
): ConfiguredAgentDefinition {
  return {
    ...agent,
    args: [...agent.args]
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
