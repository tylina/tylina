import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import {
  posix,
  win32,
  join
} from 'node:path'
import type { McpServer } from '@agentclientprotocol/sdk'

import type {
  WorkspaceAgentCatalog,
  WorkspaceAgentCatalogEntry,
  WorkspaceAgentConfiguredAgent,
  WorkspaceAgentConfiguredAgentInput,
  WorkspaceAgentConnectionTestResult,
  WorkspaceAgentTestConnectionRequest
} from '@tylina/editor-host/workspace-agent'
import {
  createAcpRuntime,
  type AcpRuntime,
  type AcpRuntimeCallbacks,
  type CreateAcpRuntimeOptions
} from './acp-runtime'
import type {
  ConfiguredAgentDefinition,
  ConfiguredAgentStore
} from './configured-agents'
import {
  createAgentExecutableEnvironment,
  resolveAgentExecutableSearchDirectories
} from './agent-executable-discovery'

// Keep the persisted identifier stable across Codex launch-source changes.
export const CODEX_AGENT_ID = 'bundled-codex'

interface DetectedAgentDefinition {
  id: string
  name: string
  command: string
  args: string[]
}

interface ResolvedAgentLaunch {
  entry: WorkspaceAgentCatalogEntry
  executablePath: string
  args: string[]
  env: NodeJS.ProcessEnv
}

export interface WorkspaceAgentCatalogService {
  listAgents(): Promise<WorkspaceAgentCatalog>
  listConfiguredAgents(): Promise<WorkspaceAgentConfiguredAgent[]>
  saveConfiguredAgent(
    input: WorkspaceAgentConfiguredAgentInput
  ): Promise<WorkspaceAgentConfiguredAgent>
  removeConfiguredAgent(id: string): Promise<void>
  testAgentConnection(
    request: WorkspaceAgentTestConnectionRequest
  ): Promise<WorkspaceAgentConnectionTestResult>
  createRuntime(options: {
    agentId: string
    cwd: string
    callbacks: AcpRuntimeCallbacks
    mcpServers?: McpServer[]
  }): Promise<AcpRuntime>
}

const DETECTED_AGENT_DEFINITIONS: DetectedAgentDefinition[] = [
  {
    id: 'gemini',
    name: 'Gemini CLI',
    command: 'gemini',
    args: ['--acp']
  },
  {
    id: 'github-copilot',
    name: 'GitHub Copilot',
    command: 'copilot',
    args: ['--acp', '--stdio']
  },
  {
    id: 'claude-agent',
    name: 'Claude Code',
    command: 'claude-agent-acp',
    args: []
  },
  {
    id: 'kimi',
    name: 'Kimi Code',
    command: 'kimi',
    args: ['acp']
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    command: 'opencode',
    args: ['acp']
  },
  {
    id: 'goose',
    name: 'goose',
    command: 'goose',
    args: ['acp']
  }
]

export function createWorkspaceAgentCatalogService({
  isPackaged,
  resourcesPath,
  clientVersion,
  executablePath = process.execPath,
  env = process.env,
  platform = process.platform,
  canExecute = createExecutableInspector(platform),
  runtimeFactory = createAcpRuntime,
  configuredAgentStore = EMPTY_CONFIGURED_AGENT_STORE,
  testCwd = resourcesPath,
  resolveExecutableDirectories = () =>
    resolveAgentExecutableSearchDirectories({ env, platform })
}: {
  isPackaged: boolean
  resourcesPath: string
  clientVersion: string
  executablePath?: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  canExecute?: (path: string) => Promise<boolean>
  runtimeFactory?: (
    options: CreateAcpRuntimeOptions
  ) => Promise<AcpRuntime>
  configuredAgentStore?: ConfiguredAgentStore
  testCwd?: string
  resolveExecutableDirectories?: () => Promise<string[]>
}): WorkspaceAgentCatalogService {
  const codexAdapterEntrypoint = resolveCodexAcpEntrypoint({
    isPackaged,
    resourcesPath
  })

  const resolveCodexLaunch = async (
    directories: string[],
    launchEnv: NodeJS.ProcessEnv
  ): Promise<ResolvedAgentLaunch | null> => {
    const codexPath = await resolveExecutableOnPath('codex', {
      env,
      platform,
      canExecute,
      directories
    })
    return codexPath
      ? createCodexLaunch({
          appExecutablePath: executablePath,
          adapterEntrypoint: codexAdapterEntrypoint,
          codexPath,
          env: launchEnv
        })
      : null
  }

  const resolveDetectedLaunches = async (
    directories: string[],
    launchEnv: NodeJS.ProcessEnv
  ): Promise<ResolvedAgentLaunch[]> => {
    const launches = await Promise.all(
      DETECTED_AGENT_DEFINITIONS.map(async (definition) => {
        const resolvedExecutable = await resolveExecutableOnPath(
          definition.command,
          { env, platform, canExecute, directories }
        )
        return resolvedExecutable
          ? createDetectedLaunch(definition, resolvedExecutable, launchEnv)
          : null
      })
    )
    return launches.filter(
      (launch): launch is ResolvedAgentLaunch => launch !== null
    )
  }

  const resolveConfiguredLaunches = async (
    directories: string[],
    launchEnv: NodeJS.ProcessEnv
  ): Promise<{
    definitions: ConfiguredAgentDefinition[]
    launches: ResolvedAgentLaunch[]
  }> => {
    const definitions = await configuredAgentStore.list()
    const launches = await Promise.all(definitions.map(async (definition) => {
      const executablePath = await resolveConfiguredExecutable(
        definition.command,
        { env, platform, canExecute, directories }
      )
      return executablePath
        ? createConfiguredLaunch(
            definition,
            executablePath,
            launchEnv,
            platform
          )
        : null
    }))
    return {
      definitions,
      launches: launches.filter(
        (launch): launch is ResolvedAgentLaunch => launch !== null
      )
    }
  }

  const resolveLaunches = async (): Promise<ResolvedAgentLaunch[]> => {
    const directories = await resolveExecutableDirectories()
    const launchEnv = createAgentExecutableEnvironment({
      env,
      platform,
      directories
    })
    const [codex, detected, configured] = await Promise.all([
      resolveCodexLaunch(directories, launchEnv),
      resolveDetectedLaunches(directories, launchEnv),
      resolveConfiguredLaunches(directories, launchEnv)
    ])
    return [
      ...(codex ? [codex] : []),
      ...detected,
      ...configured.launches
    ]
  }

  return {
    async listAgents() {
      const launches = await resolveLaunches()
      return {
        defaultAgentId: null,
        agents: launches.map((launch) => ({ ...launch.entry }))
      }
    },

    async listConfiguredAgents() {
      const directories = await resolveExecutableDirectories()
      const launchEnv = createAgentExecutableEnvironment({
        env,
        platform,
        directories
      })
      const { definitions, launches } = await resolveConfiguredLaunches(
        directories,
        launchEnv
      )
      const availableIds = new Set(
        launches.map((launch) => launch.entry.id)
      )
      return definitions.map((definition) => ({
        ...copyConfiguredAgentDefinition(definition),
        available: availableIds.has(definition.id)
      }))
    },

    async saveConfiguredAgent(input) {
      const definition = await configuredAgentStore.save(input)
      const directories = await resolveExecutableDirectories()
      const executablePath = await resolveConfiguredExecutable(
        definition.command,
        { env, platform, canExecute, directories }
      )
      return {
        ...copyConfiguredAgentDefinition(definition),
        available: executablePath !== null
      }
    },

    async removeConfiguredAgent(id) {
      await configuredAgentStore.remove(id)
    },

    async testAgentConnection({ agentId }) {
      const directories = await resolveExecutableDirectories()
      const launchEnv = createAgentExecutableEnvironment({
        env,
        platform,
        directories
      })
      const { launches } = await resolveConfiguredLaunches(
        directories,
        launchEnv
      )
      const launch = launches.find(
        (candidate) => candidate.entry.id === agentId
      )
      if (!launch) {
        throw new Error('The selected ACP agent is no longer available')
      }
      const runtime = await runtimeFactory({
        cwd: testCwd,
        callbacks: {
          onUpdate: () => undefined,
          onUnexpectedExit: () => undefined,
          requestPermission: async () => ({
            outcome: { outcome: 'cancelled' as const }
          })
        },
        executablePath: launch.executablePath,
        args: [...launch.args],
        fallbackAgentName: launch.entry.name,
        clientVersion,
        env: { ...launch.env }
      })
      try {
        return {
          agentName: runtime.agentName,
          protocolVersion: runtime.protocolVersion,
          authenticationRequired: runtime.authMethods.length > 0
        }
      } finally {
        await runtime.close()
      }
    },

    async createRuntime({ agentId, cwd, callbacks, mcpServers = [] }) {
      const launches = await resolveLaunches()
      const launch = launches.find((candidate) => candidate.entry.id === agentId)
      if (!launch) {
        throw new Error('The selected ACP agent is no longer available')
      }
      return runtimeFactory({
        cwd,
        callbacks,
        executablePath: launch.executablePath,
        args: [...launch.args],
        fallbackAgentName: launch.entry.name,
        clientVersion,
        env: { ...launch.env },
        mcpServers
      })
    }
  }
}

export async function resolveConfiguredExecutable(
  command: string,
  {
    env,
    platform,
    canExecute,
    directories
  }: {
    env: NodeJS.ProcessEnv
    platform: NodeJS.Platform
    canExecute: (path: string) => Promise<boolean>
    directories?: string[]
  }
): Promise<string | null> {
  const pathImplementation = platform === 'win32' ? win32 : posix
  if (pathImplementation.isAbsolute(command)) {
    return await canExecute(command) ? command : null
  }
  if (pathImplementation.basename(command) !== command) return null
  return resolveExecutableOnPath(command, {
    env,
    platform,
    canExecute,
    directories
  })
}

export function resolveCodexAcpEntrypoint({
  isPackaged,
  resourcesPath
}: {
  isPackaged: boolean
  resourcesPath: string
}): string {
  if (isPackaged) {
    return join(
      resourcesPath,
      'agents',
      'codex-acp',
      'dist',
      'index.js'
    )
  }
  return createRequire(import.meta.url).resolve('@agentclientprotocol/codex-acp')
}

export async function resolveExecutableOnPath(
  command: string,
  {
    env,
    platform,
    canExecute,
    directories
  }: {
    env: NodeJS.ProcessEnv
    platform: NodeJS.Platform
    canExecute: (path: string) => Promise<boolean>
    directories?: string[]
  }
): Promise<string | null> {
  const pathImplementation = platform === 'win32' ? win32 : posix
  if (!command || pathImplementation.basename(command) !== command) return null
  const pathValue = readEnvironmentValue(env, 'PATH')
  const searchDirectories = directories ?? (
    pathValue ? pathValue.split(pathImplementation.delimiter) : []
  )
  const extensions = platform === 'win32'
    ? createWindowsExecutableExtensions(command, env)
    : ['']
  for (const rawDirectory of searchDirectories) {
    const directory = unwrapQuotedPath(rawDirectory)
    if (!directory) continue
    for (const extension of extensions) {
      const candidate = pathImplementation.join(directory, `${command}${extension}`)
      if (await canExecute(candidate)) return candidate
    }
  }
  return null
}

function createCodexLaunch({
  appExecutablePath,
  adapterEntrypoint,
  codexPath,
  env
}: {
  appExecutablePath: string
  adapterEntrypoint: string
  codexPath: string
  env: NodeJS.ProcessEnv
}): ResolvedAgentLaunch {
  return {
    entry: {
      id: CODEX_AGENT_ID,
      name: 'Codex',
      description: null,
      source: 'detected',
      launchHint: 'codex'
    },
    executablePath: appExecutablePath,
    args: [adapterEntrypoint],
    env: {
      ...env,
      CODEX_PATH: codexPath,
      ELECTRON_RUN_AS_NODE: '1',
      INITIAL_AGENT_MODE: env.INITIAL_AGENT_MODE?.trim() || 'agent'
    }
  }
}

function createDetectedLaunch(
  definition: DetectedAgentDefinition,
  executablePath: string,
  env: NodeJS.ProcessEnv
): ResolvedAgentLaunch {
  return {
    entry: {
      id: definition.id,
      name: definition.name,
      description: null,
      source: 'detected',
      launchHint: [definition.command, ...definition.args].join(' ')
    },
    executablePath,
    args: [...definition.args],
    env: { ...env }
  }
}

function createConfiguredLaunch(
  definition: ConfiguredAgentDefinition,
  executablePath: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform
): ResolvedAgentLaunch {
  const pathImplementation = platform === 'win32' ? win32 : posix
  return {
    entry: {
      id: definition.id,
      name: definition.name,
      description: null,
      source: 'configured',
      launchHint: formatLaunchHint(
        pathImplementation.basename(definition.command),
        definition.args
      )
    },
    executablePath,
    args: [...definition.args],
    env: { ...env }
  }
}

function formatLaunchHint(command: string, args: string[]): string {
  return [command, ...args.map((argument) =>
    [...argument].some((character) => character.trim().length === 0)
      ? JSON.stringify(argument)
      : argument
  )].join(' ')
}

function copyConfiguredAgentDefinition(
  definition: ConfiguredAgentDefinition
): ConfiguredAgentDefinition {
  return {
    ...definition,
    args: [...definition.args]
  }
}

const EMPTY_CONFIGURED_AGENT_STORE: ConfiguredAgentStore = {
  list: async () => [],
  save: async () => {
    throw new Error('Configured ACP Agents are unavailable')
  },
  remove: async () => {
    throw new Error('Configured ACP Agents are unavailable')
  }
}

export function createExecutableInspector(
  platform: NodeJS.Platform
): (path: string) => Promise<boolean> {
  return async (path) => {
    try {
      const info = await stat(path)
      if (!info.isFile()) return false
      await access(path, platform === 'win32' ? constants.F_OK : constants.X_OK)
      return true
    } catch {
      return false
    }
  }
}

function readEnvironmentValue(
  env: NodeJS.ProcessEnv,
  name: string
): string | undefined {
  const exact = env[name]
  if (exact !== undefined) return exact
  const lowerName = name.toLocaleLowerCase()
  return Object.entries(env).find(
    ([key]) => key.toLocaleLowerCase() === lowerName
  )?.[1]
}

function createWindowsExecutableExtensions(
  command: string,
  env: NodeJS.ProcessEnv
): string[] {
  if (win32.extname(command)) return ['']
  const pathExt = readEnvironmentValue(env, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD'
  return pathExt
    .split(win32.delimiter)
    .map((extension) => extension.trim())
    .filter(Boolean)
}

function unwrapQuotedPath(path: string): string {
  const trimmed = path.trim()
  return trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2
    ? trimmed.slice(1, -1)
    : trimmed
}
