import { randomBytes, randomUUID } from 'node:crypto'
import { lstat, realpath, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'

import {
  isCanonicalVirtualWorkspaceRelativePath
} from '../../shared/virtual-workspace-path'
import {
  TYLINA_MCP_EXPORT_FORMATS,
  normalizeTylinaMcpRendererResponse,
  type TylinaMcpExportFormat,
  type TylinaMcpRendererRequest,
  type TylinaMcpRendererResult
} from '../../shared/tylina-mcp-control'
import type {
  TylinaMcpRendererControl
} from './tylina-mcp-renderer-control'
import type {
  TylinaToolRuntime,
  TylinaToolRuntimeStatus
} from './managed-tool-runtime'
import {
  MAX_MCP_TEMPLATE_FILTER_LENGTH,
  MAX_MCP_TEMPLATE_LIMIT,
  MAX_MCP_TEMPLATE_QUERY_LENGTH,
  type TylinaMcpTemplateInspectRequest,
  type TylinaMcpTemplateInspectionResult,
  type TylinaMcpTemplateListRequest,
  type TylinaMcpTemplateListResult
} from './tylina-mcp-templates'
import {
  TEMPLATE_INSPECTION_SECTIONS,
  type TemplateInspectionSection
} from '../template-gallery/registry'

const CONTROL_PATH = '/v1/control'
const MAX_CONTROL_BODY_BYTES = 16 * 1024
const MAX_CONTROL_SESSIONS = 128
const CONTROL_SESSION_TTL_MS = 12 * 60 * 60 * 1_000

export const TYLINA_MCP_CONTROL_ENV = {
  endpoint: 'TYLINA_MCP_CONTROL_ENDPOINT',
  token: 'TYLINA_MCP_CONTROL_TOKEN'
} as const

export type TylinaMcpAppControlRequest =
  | {
      kind: 'get-current-main-file'
    }
  | {
      kind: 'set-main-file'
      mainFile: string
    }
  | {
      kind: 'export-document'
      mainFile: string
      format: TylinaMcpExportFormat
      destination: string
      overwrite: boolean
      ppi: number
    }
  | {
      kind: 'get-tool-runtime'
      retry: boolean
    }
  | ({ kind: 'list-templates' } & TylinaMcpTemplateListRequest)
  | ({ kind: 'inspect-template' } & TylinaMcpTemplateInspectRequest)

export type TylinaMcpToolRuntimeControlResult = TylinaToolRuntimeStatus & {
  kind: 'tool-runtime'
}

export type TylinaMcpTemplateListControlResult = {
  kind: 'list-templates'
  result: TylinaMcpTemplateListResult
}

export type TylinaMcpTemplateInspectionControlResult = {
  kind: 'inspect-template'
  result: TylinaMcpTemplateInspectionResult
}

type TylinaMcpAppControlResult =
  | TylinaMcpRendererResult
  | TylinaMcpToolRuntimeControlResult
  | TylinaMcpTemplateListControlResult
  | TylinaMcpTemplateInspectionControlResult

export interface TylinaMcpAppControlSession {
  endpoint: string
  token: string
}

export interface TylinaMcpAppControlServer {
  createSession(options: {
    rootPath: string
    workspaceIdentityPath: string
  }): Promise<TylinaMcpAppControlSession>
  dispose(): Promise<void>
}

export interface TylinaMcpAppControlClient {
  getCurrentMainFile(): Promise<Extract<
    TylinaMcpRendererResult,
    { kind: 'get-current-main-file' }
  >>
  setMainFile(request: { mainFile: string }): Promise<Extract<
    TylinaMcpRendererResult,
    { kind: 'set-main-file' }
  >>
  exportDocument(request: {
    mainFile: string
    format: TylinaMcpExportFormat
    destination: string
    overwrite: boolean
    ppi: number
  }): Promise<Extract<
    TylinaMcpRendererResult,
    { kind: 'export-document' }
  >>
  toolRuntime(request?: { retry?: boolean }): Promise<TylinaMcpToolRuntimeControlResult>
  listTemplates(
    request: TylinaMcpTemplateListRequest
  ): Promise<TylinaMcpTemplateListResult>
  inspectTemplate(
    request: TylinaMcpTemplateInspectRequest
  ): Promise<TylinaMcpTemplateInspectionResult>
}

export interface TylinaMcpTemplateControl {
  listTemplates(
    request: TylinaMcpTemplateListRequest
  ): Promise<TylinaMcpTemplateListResult>
  inspectTemplate(
    request: TylinaMcpTemplateInspectRequest
  ): Promise<TylinaMcpTemplateInspectionResult>
}

interface ControlSessionRecord {
  rootPath: string
  workspaceIdentityPath: string
  expiresAt: number
  mutationQueue: Promise<void>
}

export function createTylinaMcpAppControlServer({
  rendererControl,
  toolRuntime,
  templates,
  now = () => Date.now()
}: {
  rendererControl: TylinaMcpRendererControl
  toolRuntime?: TylinaToolRuntime
  templates?: TylinaMcpTemplateControl
  now?: () => number
}): TylinaMcpAppControlServer {
  const sessions = new Map<string, ControlSessionRecord>()
  const server = createServer((request, response) => {
    void handleHttpRequest(request, response).catch((error) => {
      writeJson(response, 500, {
        ok: false,
        error: formatError(error)
      })
    })
  })
  let endpointPromise: Promise<string> | null = null

  return {
    async createSession({ rootPath, workspaceIdentityPath }) {
      const canonicalRootPath = await realpath(rootPath)
      if (!(await stat(canonicalRootPath)).isDirectory()) {
        throw new Error('Tylina MCP control root is not a directory')
      }
      if (!workspaceIdentityPath || workspaceIdentityPath.length > 8_192) {
        throw new Error('Tylina MCP workspace identity is invalid')
      }
      pruneSessions(now())
      if (sessions.size >= MAX_CONTROL_SESSIONS) {
        throw new Error('Tylina MCP control has too many active sessions')
      }
      const token = randomBytes(32).toString('base64url')
      sessions.set(token, {
        rootPath: canonicalRootPath,
        workspaceIdentityPath,
        expiresAt: now() + CONTROL_SESSION_TTL_MS,
        mutationQueue: Promise.resolve()
      })
      return {
        endpoint: await ensureEndpoint(),
        token
      }
    },

    async dispose() {
      sessions.clear()
      if (!server.listening) return
      await new Promise<void>((resolveClose, rejectClose) => {
        server.close((error) => error ? rejectClose(error) : resolveClose())
      })
    }
  }

  async function handleHttpRequest(
    request: IncomingMessage,
    response: ServerResponse
  ): Promise<void> {
    if (request.method !== 'POST' || request.url !== CONTROL_PATH) {
      writeJson(response, 404, { ok: false, error: 'Not found' })
      return
    }
    const token = readBearerToken(request)
    const session = token ? sessions.get(token) : null
    const currentTime = now()
    if (!token || !session || session.expiresAt <= currentTime) {
      if (token) sessions.delete(token)
      writeJson(response, 401, { ok: false, error: 'Unauthorized' })
      return
    }
    session.expiresAt = currentTime + CONTROL_SESSION_TTL_MS
    let requestValue: unknown
    try {
      requestValue = JSON.parse(await readBoundedBody(request))
    } catch {
      writeJson(response, 400, { ok: false, error: 'Invalid JSON request' })
      return
    }
    const controlRequest = normalizeControlRequest(requestValue)
    if (!controlRequest) {
      writeJson(response, 400, { ok: false, error: 'Invalid control request' })
      return
    }
    try {
      const result = controlRequest.kind === 'get-current-main-file' ||
        controlRequest.kind === 'get-tool-runtime' ||
        controlRequest.kind === 'list-templates' ||
        controlRequest.kind === 'inspect-template'
        ? await executeControlRequest(session, controlRequest)
        : await executeSessionMutation(
            session,
            () => executeControlRequest(session, controlRequest)
          )
      writeJson(response, 200, { ok: true, result })
    } catch (error) {
      writeJson(response, 409, { ok: false, error: formatError(error) })
    }
  }

  async function executeSessionMutation<T>(
    session: ControlSessionRecord,
    execute: () => Promise<T>
  ): Promise<T> {
    const result = session.mutationQueue.then(execute, execute)
    session.mutationQueue = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  async function executeControlRequest(
    session: ControlSessionRecord,
    request: TylinaMcpAppControlRequest
  ): Promise<TylinaMcpAppControlResult> {
    const { rootPath, workspaceIdentityPath } = session
    if (request.kind === 'get-tool-runtime') {
      const status = toolRuntime
        ? await toolRuntime.request({ retry: request.retry })
        : {
            status: 'unavailable' as const,
            environment: {},
            message: 'Tylina tool runtime is unavailable.',
            retryable: false as const
          }
      return { kind: 'tool-runtime', ...status }
    }
    if (request.kind === 'list-templates') {
      if (!templates) throw new Error('Tylina template registry is unavailable')
      return {
        kind: 'list-templates',
        result: await templates.listTemplates(request)
      }
    }
    if (request.kind === 'inspect-template') {
      if (!templates) throw new Error('Tylina template registry is unavailable')
      return {
        kind: 'inspect-template',
        result: await templates.inspectTemplate(request)
      }
    }
    const requestBase = {
      requestId: randomUUID(),
      workspaceIdentityPath
    }
    if (request.kind === 'get-current-main-file') {
      const result = await rendererControl.request({
        ...requestBase,
        kind: 'get-current-main-file'
      })
      if (result.kind !== 'get-current-main-file') {
        throw new Error('Tylina did not return the current main file')
      }
      if (result.mainFile) {
        const currentMainFilePath = await resolveOwnedPath({
          rootPath,
          relativePath: result.mainFile,
          expectedKind: 'file'
        })
        if (extname(currentMainFilePath).toLocaleLowerCase() !== '.typ') {
          throw new Error('The current Tylina main file is not a .typ file')
        }
      }
      return result
    }
    const mainFilePath = await resolveOwnedPath({
      rootPath,
      relativePath: request.mainFile,
      expectedKind: 'file'
    })
    if (extname(mainFilePath).toLocaleLowerCase() !== '.typ') {
      throw new Error('Tylina main file must be a .typ file')
    }
    const base = {
      ...requestBase,
      mainFileRelativePath: request.mainFile
    }
    if (request.kind === 'set-main-file') {
      const result = await rendererControl.request({
        ...base,
        kind: 'set-main-file'
      })
      if (result.kind !== 'set-main-file' || result.mainFile !== request.mainFile) {
        throw new Error('Tylina did not confirm the requested main file')
      }
      return result
    }

    const destinationPath = await resolveExportDestination({
      rootPath,
      relativePath: request.destination,
      format: request.format,
      overwrite: request.overwrite
    })
    const rendererRequest: TylinaMcpRendererRequest = {
      ...base,
      kind: 'export-document',
      format: request.format,
      destinationPath,
      destinationRelativePath: request.destination,
      overwrite: request.overwrite,
      ppi: request.ppi
    }
    const result = await rendererControl.request(rendererRequest)
    if (result.kind !== 'export-document' || result.format !== request.format) {
      throw new Error('Tylina did not confirm the requested export')
    }
    for (const path of result.paths) {
      await resolveOwnedPath({
        rootPath,
        relativePath: path,
        expectedKind: 'file'
      })
    }
    return result
  }

  function ensureEndpoint(): Promise<string> {
    endpointPromise ??= new Promise((resolveEndpoint, rejectEndpoint) => {
      const handleError = (error: Error): void => rejectEndpoint(error)
      server.once('error', handleError)
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', handleError)
        const address = server.address()
        if (!address || typeof address === 'string') {
          rejectEndpoint(new Error('Tylina MCP control address is unavailable'))
          return
        }
        resolveEndpoint(`http://127.0.0.1:${address.port}${CONTROL_PATH}`)
      })
    })
    return endpointPromise
  }

  function pruneSessions(currentTime: number): void {
    for (const [token, session] of sessions) {
      if (session.expiresAt <= currentTime) sessions.delete(token)
    }
  }
}

export function createTylinaMcpAppControlClient({
  endpoint,
  token,
  timeoutMs = 120_000
}: TylinaMcpAppControlSession & {
  timeoutMs?: number
}): TylinaMcpAppControlClient {
  const execute = async (
    request: TylinaMcpAppControlRequest
  ): Promise<TylinaMcpAppControlResult> => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify(request),
        signal: controller.signal
      })
      const value: unknown = await response.json()
      if (!value || typeof value !== 'object') {
        throw new Error('Tylina MCP control returned an invalid response')
      }
      const envelope = value as {
        ok?: unknown
        result?: unknown
        error?: unknown
      }
      if (envelope.ok !== true) {
        throw new Error(
          typeof envelope.error === 'string'
            ? envelope.error
            : 'Tylina MCP control request failed'
        )
      }
      return requireControlResult(envelope.result)
    } finally {
      clearTimeout(timeout)
    }
  }

  return {
    async getCurrentMainFile() {
      const result = await execute({ kind: 'get-current-main-file' })
      if (result.kind !== 'get-current-main-file') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result
    },
    async setMainFile({ mainFile }) {
      const result = await execute({ kind: 'set-main-file', mainFile })
      if (result.kind !== 'set-main-file') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result
    },
    async exportDocument(request) {
      const result = await execute({ kind: 'export-document', ...request })
      if (result.kind !== 'export-document') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result
    },
    async toolRuntime({ retry = false } = {}) {
      const result = await execute({ kind: 'get-tool-runtime', retry })
      if (result.kind !== 'tool-runtime') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result
    },
    async listTemplates(request) {
      const result = await execute({ kind: 'list-templates', ...request })
      if (result.kind !== 'list-templates') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result.result
    },
    async inspectTemplate(request) {
      const result = await execute({ kind: 'inspect-template', ...request })
      if (result.kind !== 'inspect-template') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result.result
    }
  }
}

function normalizeControlRequest(value: unknown): TylinaMcpAppControlRequest | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (candidate.kind === 'get-current-main-file') {
    return { kind: 'get-current-main-file' }
  }
  if (
    candidate.kind === 'get-tool-runtime' &&
    typeof candidate.retry === 'boolean'
  ) {
    return { kind: 'get-tool-runtime', retry: candidate.retry }
  }
  if (candidate.kind === 'list-templates') {
    const query = normalizeOptionalText(
      candidate.query,
      MAX_MCP_TEMPLATE_QUERY_LENGTH
    )
    const category = normalizeOptionalText(
      candidate.category,
      MAX_MCP_TEMPLATE_FILTER_LENGTH
    )
    const discipline = normalizeOptionalText(
      candidate.discipline,
      MAX_MCP_TEMPLATE_FILTER_LENGTH
    )
    if (
      query === undefined ||
      category === undefined ||
      discipline === undefined ||
      !Number.isInteger(candidate.offset) ||
      (candidate.offset as number) < 0 ||
      !Number.isInteger(candidate.limit) ||
      (candidate.limit as number) < 1 ||
      (candidate.limit as number) > MAX_MCP_TEMPLATE_LIMIT
    ) return null
    return {
      kind: 'list-templates',
      ...(query === null ? {} : { query }),
      ...(category === null ? {} : { category }),
      ...(discipline === null ? {} : { discipline }),
      offset: candidate.offset as number,
      limit: candidate.limit as number
    }
  }
  if (
    candidate.kind === 'inspect-template' &&
    typeof candidate.spec === 'string' &&
    candidate.spec.length > 0 &&
    candidate.spec.length <= 512 &&
    Array.isArray(candidate.include) &&
    candidate.include.length > 0 &&
    candidate.include.length <= TEMPLATE_INSPECTION_SECTIONS.length &&
    candidate.include.every(isTemplateInspectionSection) &&
    new Set(candidate.include).size === candidate.include.length
  ) {
    return {
      kind: 'inspect-template',
      spec: candidate.spec,
      include: candidate.include as TemplateInspectionSection[]
    }
  }
  const mainFile = candidate.mainFile
  if (
    typeof mainFile !== 'string' ||
    !isCanonicalVirtualWorkspaceRelativePath(mainFile)
  ) return null
  if (candidate.kind === 'set-main-file') {
    return { kind: 'set-main-file', mainFile }
  }
  if (
    candidate.kind !== 'export-document' ||
    !isExportFormat(candidate.format) ||
    typeof candidate.destination !== 'string' ||
    !isCanonicalVirtualWorkspaceRelativePath(candidate.destination) ||
    typeof candidate.overwrite !== 'boolean' ||
    typeof candidate.ppi !== 'number' ||
    !Number.isInteger(candidate.ppi) ||
    candidate.ppi < 36 ||
    candidate.ppi > 288
  ) {
    return null
  }
  return {
    kind: 'export-document',
    mainFile,
    format: candidate.format,
    destination: candidate.destination,
    overwrite: candidate.overwrite,
    ppi: candidate.ppi
  }
}

async function resolveExportDestination({
  rootPath,
  relativePath,
  format,
  overwrite
}: {
  rootPath: string
  relativePath: string
  format: TylinaMcpExportFormat
  overwrite: boolean
}): Promise<string> {
  const destinationPath = resolveContainedPath(rootPath, relativePath)
  if (format === 'pdf' && extname(destinationPath).toLocaleLowerCase() !== '.pdf') {
    throw new Error('PDF export destination must end in .pdf')
  }
  const metadata = await lstat(destinationPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (!metadata) {
    await assertOwnedDestinationParent(rootPath, destinationPath)
    return destinationPath
  }
  if (metadata.isSymbolicLink()) {
    throw new Error('Export destination must not be a symbolic link')
  }
  assertContainedPath(rootPath, await realpath(destinationPath))
  if (!overwrite) {
    throw new Error('Export destination already exists; set overwrite to replace it')
  }
  if (format === 'pdf' ? !metadata.isFile() : !metadata.isDirectory()) {
    throw new Error('Export destination has the wrong kind')
  }
  return destinationPath
}

async function resolveOwnedPath({
  rootPath,
  relativePath,
  expectedKind
}: {
  rootPath: string
  relativePath: string
  expectedKind: 'file' | 'directory'
}): Promise<string> {
  const path = resolveContainedPath(rootPath, relativePath)
  const metadata = await lstat(path)
  if (metadata.isSymbolicLink()) {
    throw new Error('Tylina MCP control paths must not be symbolic links')
  }
  if (expectedKind === 'file' ? !metadata.isFile() : !metadata.isDirectory()) {
    throw new Error(`Tylina MCP control path is not a ${expectedKind}`)
  }
  const canonicalPath = await realpath(path)
  assertContainedPath(rootPath, canonicalPath)
  return canonicalPath
}

function resolveContainedPath(rootPath: string, relativePath: string): string {
  if (!isCanonicalVirtualWorkspaceRelativePath(relativePath)) {
    throw new Error('Tylina MCP control path is invalid')
  }
  const path = resolve(rootPath, ...relativePath.split('/'))
  assertContainedPath(rootPath, path)
  return path
}

function assertContainedPath(rootPath: string, path: string): void {
  const relativePath = relative(rootPath, path)
  if (
    relativePath.length === 0 ||
    isAbsolute(relativePath) ||
    relativePath.split(sep).includes('..')
  ) {
    throw new Error('Tylina MCP control path is outside the workspace')
  }
}

async function assertOwnedDestinationParent(
  rootPath: string,
  destinationPath: string
): Promise<void> {
  let candidate = dirname(destinationPath)
  while (true) {
    try {
      assertPathAtOrInsideRoot(rootPath, await realpath(candidate))
      return
    } catch (error) {
      if (!isMissingPathError(error)) throw error
      const parent = dirname(candidate)
      if (parent === candidate) {
        throw new Error('Export destination parent is unavailable')
      }
      candidate = parent
    }
  }
}

function assertPathAtOrInsideRoot(rootPath: string, path: string): void {
  const relativePath = relative(rootPath, path)
  if (
    isAbsolute(relativePath) ||
    relativePath.split(sep).includes('..')
  ) {
    throw new Error('Tylina MCP control path is outside the workspace')
  }
}

function isMissingPathError(error: unknown): boolean {
  return error instanceof Error &&
    'code' in error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
}

async function readBoundedBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let byteLength = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    byteLength += buffer.length
    if (byteLength > MAX_CONTROL_BODY_BYTES) {
      throw new Error('Tylina MCP control request is too large')
    }
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function readBearerToken(request: IncomingMessage): string | null {
  const authorization = request.headers.authorization
  if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) {
    return null
  }
  const token = authorization.slice('Bearer '.length)
  return token.length > 0 && token.length <= 256 ? token : null
}

function requireControlResult(value: unknown): TylinaMcpAppControlResult {
  const templateResult = normalizeTemplateControlResult(value)
  if (templateResult) return templateResult
  const toolRuntime = normalizeToolRuntimeResult(value)
  if (toolRuntime) return toolRuntime
  const response = normalizeTylinaMcpRendererResponse({
    requestId: 'control-client',
    ok: true,
    result: value
  })
  if (response?.ok && response.result) return response.result
  throw new Error('Tylina MCP control returned an invalid result')
}

function normalizeTemplateControlResult(
  value: unknown
): TylinaMcpTemplateListControlResult | TylinaMcpTemplateInspectionControlResult | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (
    candidate.kind !== 'list-templates' &&
    candidate.kind !== 'inspect-template'
  ) return null
  if (!candidate.result || typeof candidate.result !== 'object') return null
  const result = candidate.result as Record<string, unknown>
  if (typeof result.available !== 'boolean') return null
  return candidate.kind === 'list-templates'
    ? {
        kind: 'list-templates',
        result: candidate.result as TylinaMcpTemplateListResult
      }
    : {
        kind: 'inspect-template',
        result: candidate.result as TylinaMcpTemplateInspectionResult
      }
}

function normalizeOptionalText(
  value: unknown,
  maximumLength: number
): string | null | undefined {
  if (value === undefined) return null
  return typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= maximumLength
    ? value
    : undefined
}

function isTemplateInspectionSection(
  value: unknown
): value is TemplateInspectionSection {
  return typeof value === 'string' &&
    TEMPLATE_INSPECTION_SECTIONS.some((section) => section === value)
}

function normalizeToolRuntimeResult(
  value: unknown
): TylinaMcpToolRuntimeControlResult | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (
    candidate.kind !== 'tool-runtime' ||
    typeof candidate.status !== 'string' ||
    !candidate.environment ||
    typeof candidate.environment !== 'object' ||
    Array.isArray(candidate.environment) ||
    Object.values(candidate.environment).some((item) => typeof item !== 'string')
  ) return null
  const environment = candidate.environment as Record<string, string>
  if (
    candidate.status === 'ready' &&
    typeof candidate.uvExecutable === 'string' &&
    isAbsolute(candidate.uvExecutable) &&
    (candidate.uvSource === 'system' || candidate.uvSource === 'managed')
  ) {
    return {
      kind: 'tool-runtime',
      status: 'ready',
      uvExecutable: candidate.uvExecutable,
      uvSource: candidate.uvSource,
      environment
    }
  }
  if (
    candidate.status === 'installing' &&
    typeof candidate.message === 'string'
  ) {
    return {
      kind: 'tool-runtime',
      status: 'installing',
      environment,
      message: candidate.message
    }
  }
  if (
    candidate.status === 'failed' &&
    typeof candidate.message === 'string' &&
    candidate.retryable === true
  ) {
    return {
      kind: 'tool-runtime',
      status: 'failed',
      environment,
      message: candidate.message,
      retryable: true
    }
  }
  if (
    candidate.status === 'unavailable' &&
    typeof candidate.message === 'string' &&
    candidate.retryable === false
  ) {
    return {
      kind: 'tool-runtime',
      status: 'unavailable',
      environment,
      message: candidate.message,
      retryable: false
    }
  }
  return null
}

function isExportFormat(value: unknown): value is TylinaMcpExportFormat {
  return typeof value === 'string' &&
    TYLINA_MCP_EXPORT_FORMATS.some((format) => format === value)
}

function writeJson(response: ServerResponse, status: number, value: object): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(value))
}

function formatError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.slice(0, 8_192)
}
