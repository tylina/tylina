import { isAbsolute } from 'node:path'
import { createNodePdfOcrRuntimeAssets } from '@tylina/document-formats/node-ocr'
import { listCoreSkillResources } from '@tylina/agent-tools/core-skill-collection'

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
  createTylinaMcpSkillResourceReader,
  loadTylinaMcpCoreSkillInstructions
} from './workspace-agent/tylina-mcp-skills'
import {
  TYLINA_MCP_CONTROL_ENV,
  createTylinaMcpAppControlClient
} from './workspace-agent/tylina-mcp-app-control'
import {
  installStdioServerLifecycle
} from './workspace-agent/stdio-lifecycle'

const SERVER_VERSION = '0.5.0'
const activeTools = new Set<TylinaMcpToolService>()
const skillsRootPath = readAbsoluteEnvironmentPath(
  process.env,
  'TYLINA_MCP_SKILLS_ROOT',
  true
) as string
const ocrAssetsRootPath = readAbsoluteEnvironmentPath(
  process.env,
  'TYLINA_MCP_OCR_ASSETS_ROOT',
  false
)
const bundledSkillReader = createTylinaMcpSkillResourceReader({
  skillsRootPath
})
const coreSkillInstructions = await loadTylinaMcpCoreSkillInstructions({
  skillsRootPath
})

const handle = serveStdio(() => {
  const { tools, control } = createToolServiceFromEnvironment(process.env)
  activeTools.add(tools)
  return createTylinaMcpServer({
    tools,
    reviewedEdits: control,
    version: SERVER_VERSION,
    coreSkillInstructions,
    listBundledSkills: () => listCoreSkillResources(bundledSkillReader),
    listSkills: () => control.listManagedSkills()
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
): {
  tools: TylinaMcpToolService
  control: ReturnType<typeof createTylinaMcpAppControlClient>
} {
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
  const configuredSidecar = readSidecarOptions(env)
  const controlEndpoint = readLoopbackControlEndpoint(env)
  const controlToken = readEnvironmentText(env, TYLINA_MCP_CONTROL_ENV.token)
  const control = createTylinaMcpAppControlClient({
    endpoint: controlEndpoint,
    token: controlToken
  })
  const readSkillResource = (request: { path: string }) =>
    request.path.startsWith('user/') || request.path.startsWith('workspace/')
      ? control.readManagedSkillResource(request.path)
      : bundledSkillReader(request)
  const tools = createTylinaMcpToolService({
    rootPath: rootPath as string,
    mainFilePath,
    ...(ocrAssetsRootPath
      ? { pdfOcrRuntimeAssets: createNodePdfOcrRuntimeAssets(ocrAssetsRootPath) }
      : {}),
    readSkillResource,
    openImageRequest: (input, init) => fetch(input, init),
    appControl: control,
    intelligence: createDocumentIntelligenceService(
      configuredSidecar ?? createDefaultSidecarProcessOptions(rootPath as string)
    )
  })
  return { tools, control }
}

function readLoopbackControlEndpoint(env: NodeJS.ProcessEnv): string {
  const value = readEnvironmentText(env, TYLINA_MCP_CONTROL_ENV.endpoint)
  const endpoint = new URL(value)
  if (
    endpoint.protocol !== 'http:' ||
    endpoint.hostname !== '127.0.0.1' ||
    endpoint.username ||
    endpoint.password
  ) {
    throw new Error(`Invalid ${TYLINA_MCP_CONTROL_ENV.endpoint}`)
  }
  return endpoint.toString()
}

function readEnvironmentText(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim()
  if (!value || value.length > 8_192) throw new Error(`Missing ${name}`)
  return value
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
