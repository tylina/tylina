import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import {
  posix,
  win32,
  join
} from 'node:path'

import type {
  WorkspaceAgentCatalog,
  WorkspaceAgentCatalogEntry
} from '../../shared/workspace-agent'
import {
  createAcpRuntime,
  type AcpRuntime,
  type AcpRuntimeCallbacks
} from './acp-runtime'

export const BUNDLED_CODEX_AGENT_ID = 'bundled-codex'

interface DetectedAgentDefinition {
  id: string
  name: string
  description: string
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
  createRuntime(options: {
    agentId: string
    cwd: string
    callbacks: AcpRuntimeCallbacks
  }): Promise<AcpRuntime>
}

const DETECTED_AGENT_DEFINITIONS: DetectedAgentDefinition[] = [
  {
    id: 'gemini',
    name: 'Gemini CLI',
    description: 'Google Gemini CLI running in ACP mode.',
    command: 'gemini',
    args: ['--acp']
  },
  {
    id: 'github-copilot',
    name: 'GitHub Copilot',
    description: 'GitHub Copilot CLI running as an ACP agent.',
    command: 'copilot',
    args: ['--acp']
  },
  {
    id: 'claude-agent',
    name: 'Claude Agent',
    description: 'Claude Agent ACP installed on this computer.',
    command: 'claude-agent-acp',
    args: []
  },
  {
    id: 'goose',
    name: 'goose',
    description: 'The local goose agent running in ACP mode.',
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
  canExecute = createExecutableInspector(platform)
}: {
  isPackaged: boolean
  resourcesPath: string
  clientVersion: string
  executablePath?: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  canExecute?: (path: string) => Promise<boolean>
}): WorkspaceAgentCatalogService {
  const bundledEntrypoint = resolveCodexAcpEntrypoint({
    isPackaged,
    resourcesPath
  })

  const resolveLaunches = async (): Promise<ResolvedAgentLaunch[]> => {
    const detected = await Promise.all(
      DETECTED_AGENT_DEFINITIONS.map(async (definition) => {
        const resolvedExecutable = await resolveExecutableOnPath(
          definition.command,
          { env, platform, canExecute }
        )
        return resolvedExecutable
          ? createDetectedLaunch(definition, resolvedExecutable, env)
          : null
      })
    )
    return [
      createBundledCodexLaunch({
        executablePath,
        entrypoint: bundledEntrypoint,
        env
      }),
      ...detected.filter((launch): launch is ResolvedAgentLaunch => launch !== null)
    ]
  }

  return {
    async listAgents() {
      const launches = await resolveLaunches()
      return {
        defaultAgentId: BUNDLED_CODEX_AGENT_ID,
        agents: launches.map((launch) => ({ ...launch.entry }))
      }
    },

    async createRuntime({ agentId, cwd, callbacks }) {
      const launches = await resolveLaunches()
      const launch = launches.find((candidate) => candidate.entry.id === agentId)
      if (!launch) {
        throw new Error('The selected ACP agent is no longer available')
      }
      return createAcpRuntime({
        cwd,
        callbacks,
        executablePath: launch.executablePath,
        args: [...launch.args],
        fallbackAgentName: launch.entry.name,
        clientVersion,
        env: { ...launch.env }
      })
    }
  }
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
      'app.asar.unpacked',
      'node_modules',
      '@agentclientprotocol',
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
    canExecute
  }: {
    env: NodeJS.ProcessEnv
    platform: NodeJS.Platform
    canExecute: (path: string) => Promise<boolean>
  }
): Promise<string | null> {
  const pathImplementation = platform === 'win32' ? win32 : posix
  if (!command || pathImplementation.basename(command) !== command) return null
  const pathValue = readEnvironmentValue(env, 'PATH')
  if (!pathValue) return null
  const extensions = platform === 'win32'
    ? createWindowsExecutableExtensions(command, env)
    : ['']
  for (const rawDirectory of pathValue.split(pathImplementation.delimiter)) {
    const directory = unwrapQuotedPath(rawDirectory)
    if (!directory) continue
    for (const extension of extensions) {
      const candidate = pathImplementation.join(directory, `${command}${extension}`)
      if (await canExecute(candidate)) return candidate
    }
  }
  return null
}

function createBundledCodexLaunch({
  executablePath,
  entrypoint,
  env
}: {
  executablePath: string
  entrypoint: string
  env: NodeJS.ProcessEnv
}): ResolvedAgentLaunch {
  return {
    entry: {
      id: BUNDLED_CODEX_AGENT_ID,
      name: 'Codex',
      description: 'The ACP agent included with Tylina.',
      source: 'bundled',
      launchHint: null
    },
    executablePath,
    args: [entrypoint],
    env: {
      ...env,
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
      description: definition.description,
      source: 'detected',
      launchHint: [definition.command, ...definition.args].join(' ')
    },
    executablePath,
    args: [...definition.args],
    env: { ...env }
  }
}

function createExecutableInspector(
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
