import { isAbsolute } from 'node:path'

import { serveStdio } from '@modelcontextprotocol/server/stdio'

import {
  createDefaultSidecarProcessOptions,
  createDocumentIntelligenceService,
  type SidecarProcessOptions
} from './document-intelligence/service'
import {
  createTylinaMcpServer
} from './workspace-agent/tylina-mcp-server'
import {
  createTylinaMcpToolService,
  type TylinaMcpToolService
} from './workspace-agent/tylina-mcp-tools'
import {
  createTylinaMcpSkillResourceReader
} from './workspace-agent/tylina-mcp-skills'
import {
  installStdioServerLifecycle
} from './workspace-agent/stdio-lifecycle'

const SERVER_VERSION = '0.4.0'
const activeTools = new Set<TylinaMcpToolService>()

const handle = serveStdio(() => {
  const tools = createToolServiceFromEnvironment(process.env)
  activeTools.add(tools)
  return createTylinaMcpServer({
    tools,
    version: SERVER_VERSION
  })
}, {
  onerror(error) {
    process.stderr.write(`Tylina MCP: ${error.message}\n`)
  }
})

installStdioServerLifecycle({
  signals: process,
  input: process.stdin,
  close: () => handle.close(),
  dispose() {
    for (const tools of activeTools) tools.dispose()
  },
  exit: (code) => process.exit(code),
  onError(error) {
    process.stderr.write(`Tylina MCP shutdown: ${formatError(error)}\n`)
  }
})

function createToolServiceFromEnvironment(
  env: NodeJS.ProcessEnv
): TylinaMcpToolService {
  const rootPath = readAbsoluteEnvironmentPath(
    env,
    'TYLINA_MCP_WORKSPACE_ROOT',
    true
  )
  const mainFilePath = readAbsoluteEnvironmentPath(
    env,
    'TYLINA_MCP_MAIN_FILE',
    false
  )
  const skillsRootPath = readAbsoluteEnvironmentPath(
    env,
    'TYLINA_MCP_SKILLS_ROOT',
    true
  )
  const configuredSidecar = readSidecarOptions(env)
  return createTylinaMcpToolService({
    rootPath: rootPath as string,
    mainFilePath,
    readSkillResource: createTylinaMcpSkillResourceReader({
      skillsRootPath: skillsRootPath as string
    }),
    intelligence: createDocumentIntelligenceService(
      configuredSidecar ?? createDefaultSidecarProcessOptions(rootPath as string)
    )
  })
}

function readSidecarOptions(
  env: NodeJS.ProcessEnv
): SidecarProcessOptions | null {
  const command = env.TYLINA_MCP_SIDECAR_COMMAND?.trim()
  if (!command) return null
  const args = parseStringArray(env.TYLINA_MCP_SIDECAR_ARGS)
  const cwd = env.TYLINA_MCP_SIDECAR_CWD?.trim()
  return {
    command,
    args,
    ...(cwd ? { cwd } : {})
  }
}

function parseStringArray(value: string | undefined): string[] {
  if (!value) return []
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string')) {
    throw new Error('Invalid Tylina MCP sidecar arguments')
  }
  return parsed
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function readAbsoluteEnvironmentPath(
  env: NodeJS.ProcessEnv,
  name: string,
  required: boolean
): string | null {
  const value = env[name]?.trim()
  if (!value) {
    if (required) throw new Error(`Missing ${name}`)
    return null
  }
  if (!isAbsolute(value)) throw new Error(`Invalid ${name}`)
  return value
}
