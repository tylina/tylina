import { normalizePresenterControlRequest, type PresenterControlRequest } from '@tylina/editor-host/presenter-control'
import { normalizeWorkspaceInspectionRequest, type WorkspaceInspectionRequest, type WorkspaceInspectionHandler } from '@tylina/editor-host/workspace-inspection'
import { normalizeWorkspaceFileCommand, type WorkspaceFileCommand, type WorkspaceFileCommandHandler } from '@tylina/editor-host/workspace-file-commands'
import { normalizeTylinaViewChange, type TylinaViewChange } from '@tylina/editor-host/view-control'
import { randomBytes, randomUUID } from 'node:crypto'
import { lstat, realpath, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'

import {
  isCanonicalVirtualWorkspaceRelativePath
} from '@tylina/editor-host/virtual-workspace-path'
import {
  isTylinaMcpSingleFileExportFormat,
  TYLINA_MCP_EXPORT_FORMATS,
  tylinaMcpExportExtension,
  normalizeTylinaMcpRendererResponse,
  normalizeReviewedEditRequest,
  type ReviewedEditRequest,
  type TylinaMcpExportFormat,
  type TylinaMcpRendererRequest,
  type TylinaMcpRendererResult
} from '@tylina/editor-host/tylina-mcp-control'
import type {
  TylinaMcpRendererControl
} from './tylina-mcp-renderer-control'
import {
  normalizeTylinaMcpTemplateControlRequest,
  normalizeTylinaMcpTemplateControlResult,
  type TylinaMcpTemplateControlRequest,
  type TylinaMcpTemplateControlResult
} from './tylina-mcp-template-control'
import type {
  MaterializeTemplate,
  TylinaMcpTemplateInspectRequest,
  TylinaMcpTemplateInspectionResult,
  TylinaMcpTemplateListRequest,
  TylinaMcpTemplateListResult,
  TylinaMcpTemplateMaterializationResult,
  TylinaMcpTemplateMaterializeRequest
} from '@tylina/agent-tools/templates'
import { createSkillResourceReader } from '@tylina/agent-tools/skills'
import type { ManagedSkillService } from '@tylina/agent-tools/managed-skills'
import type { TylinaMcpSkillResourceResult } from '@tylina/agent-tools/skills'
import {
  normalizeManagedSkillControlRequest,
  normalizeManagedSkillControlResult,
  type TylinaMcpManagedSkillCatalogEntry,
  type TylinaMcpManagedSkillControlRequest,
  type TylinaMcpManagedSkillControlResult
} from './tylina-mcp-managed-skills'
import {
  normalizeTylinaMcpPackageControlRequest,
  normalizeTylinaMcpPackageControlResult,
  type TylinaMcpPackageControlRequest,
  type TylinaMcpPackageControlResult
} from './tylina-mcp-package-control'
import type { InspectPackage } from '@tylina/agent-tools/package-tools'

const CONTROL_PATH = '/v1/control'
const MAX_CONTROL_BODY_BYTES = 3 * 1024 * 1024
const MAX_CONTROL_SESSIONS = 128
const CONTROL_SESSION_TTL_MS = 12 * 60 * 60 * 1_000

export const TYLINA_MCP_CONTROL_ENV = {
  endpoint: 'TYLINA_MCP_CONTROL_ENDPOINT',
  token: 'TYLINA_MCP_CONTROL_TOKEN'
} as const

export type TylinaMcpAppControlRequest =
  | ReviewedEditRequest
  | WorkspaceInspectionRequest
  | WorkspaceFileCommand
  | { kind: 'presenter-control'; command: PresenterControlRequest }
  | { kind: 'get-view-state' }
  | { kind: 'set-view'; change: TylinaViewChange }
  | { kind: 'get-editor-context' }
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
  | TylinaMcpManagedSkillControlRequest
  | TylinaMcpPackageControlRequest
  | TylinaMcpTemplateControlRequest

type TylinaMcpAppControlResult =
  | TylinaMcpRendererResult
  | TylinaMcpManagedSkillControlResult
  | TylinaMcpPackageControlResult
  | TylinaMcpTemplateControlResult

export interface TylinaMcpAppControlSession {
  endpoint: string
  token: string
}

export interface TylinaMcpAppControlServer {
  createSession(options: {
    rootPath: string
    workspaceIdentityPath: string
  }): Promise<TylinaMcpAppControlSession>
  revokeSession(token: string): void
  dispose(): Promise<void>
}

export interface TylinaMcpAppControlClient {
  requestEditReview(request: Omit<Extract<ReviewedEditRequest, { kind: 'request-edit-review' }>, 'kind'>, signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'request-edit-review' }>>
  getEditReview(proposalId: string, signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'get-edit-review' }>>
  getWorkspaceSnapshot: WorkspaceInspectionHandler
  fileCommand: WorkspaceFileCommandHandler
  presenterControl(command: PresenterControlRequest, signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'presenter-control' }>>
  getViewState(signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'get-view-state' }>>
  setView(change: TylinaViewChange, signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'set-view' }>>
  getEditorContext(signal?: AbortSignal): Promise<Extract<TylinaMcpRendererResult, { kind: 'get-editor-context' }>>
  getCurrentMainFile(signal?: AbortSignal): Promise<Extract<
    TylinaMcpRendererResult,
    { kind: 'get-current-main-file' }
  >>
  setMainFile(request: { mainFile: string }, signal?: AbortSignal): Promise<Extract<
    TylinaMcpRendererResult,
    { kind: 'set-main-file' }
  >>
  exportDocument(request: {
    mainFile: string
    format: TylinaMcpExportFormat
    destination: string
    overwrite: boolean
    ppi: number
  }, signal?: AbortSignal): Promise<Extract<
    TylinaMcpRendererResult,
    { kind: 'export-document' }
  >>
  listManagedSkills(): Promise<TylinaMcpManagedSkillCatalogEntry[]>
  readManagedSkillResource(path: string): Promise<TylinaMcpSkillResourceResult>
  listTemplates(
    request: TylinaMcpTemplateListRequest
  ): Promise<TylinaMcpTemplateListResult>
  inspectTemplate(
    request: TylinaMcpTemplateInspectRequest
  ): Promise<TylinaMcpTemplateInspectionResult>
  materializeTemplate(
    request: TylinaMcpTemplateMaterializeRequest
  ): Promise<TylinaMcpTemplateMaterializationResult>
  inspectPackage: InspectPackage
}

export interface TylinaMcpTemplateControl {
  listTemplates(
    request: TylinaMcpTemplateListRequest
  ): Promise<TylinaMcpTemplateListResult>
  inspectTemplate(
    request: TylinaMcpTemplateInspectRequest
  ): Promise<TylinaMcpTemplateInspectionResult>
  materializeTemplate: MaterializeTemplate
}

export interface TylinaMcpPackageControl {
  inspectPackage: InspectPackage
}

interface ControlSessionRecord {
  generation: string
  hasReviewRequests: boolean
  rootPath: string
  workspaceIdentityPath: string
  expiresAt: number
  mutationQueue: Promise<void>
  requests: Set<AbortController>
}

export function createTylinaMcpAppControlServer({
  rendererControl,
  templates,
  packages,
  managedSkills,
  now = () => Date.now()
}: {
  rendererControl: TylinaMcpRendererControl
  templates?: TylinaMcpTemplateControl
  packages?: TylinaMcpPackageControl
  managedSkills?: ManagedSkillService
  now?: () => number
}): TylinaMcpAppControlServer {
  const sessions = new Map<string, ControlSessionRecord>()
  const activeRequests = new Set<AbortController>()
  let disposed = false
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
      if (disposed) throw new Error('Tylina MCP control is disposed')
      const canonicalRootPath = await realpath(rootPath)
      if (!(await stat(canonicalRootPath)).isDirectory()) {
        throw new Error('Tylina MCP control root is not a directory')
      }
      if (disposed) throw new Error('Tylina MCP control is disposed')
      if (!workspaceIdentityPath || workspaceIdentityPath.length > 8_192) {
        throw new Error('Tylina MCP workspace identity is invalid')
      }
      pruneSessions(now())
      if (sessions.size >= MAX_CONTROL_SESSIONS) {
        throw new Error('Tylina MCP control has too many active sessions')
      }
      const token = randomBytes(32).toString('base64url')
      sessions.set(token, {
        generation: randomUUID(),
        hasReviewRequests: false,
        rootPath: canonicalRootPath,
        workspaceIdentityPath,
        expiresAt: now() + CONTROL_SESSION_TTL_MS,
        mutationQueue: Promise.resolve(),
        requests: new Set()
      })
      return {
        endpoint: await ensureEndpoint(),
        token
      }
    },

    revokeSession,

    async dispose() {
      disposed = true
      for (const controller of activeRequests) controller.abort(new Error('Tylina MCP control disposed'))
      for (const token of sessions.keys()) revokeSession(token)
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
      if (token) revokeSession(token)
      writeJson(response, 401, { ok: false, error: 'Unauthorized' })
      return
    }
    session.expiresAt = currentTime + CONTROL_SESSION_TTL_MS
    if (disposed || activeRequests.size >= 128) {
      writeJson(response, 503, { ok: false, error: 'Tylina MCP control is busy or closed' })
      return
    }
    const controller = new AbortController()
    activeRequests.add(controller)
    session.requests.add(controller)
    const disconnected = () => {
      if (!response.writableFinished) controller.abort(new Error('Tylina MCP client disconnected'))
    }
    const cancelled = () => {
      request.destroy()
      response.destroy()
    }
    response.once('close', disconnected)
    controller.signal.addEventListener('abort', cancelled, { once: true })
    const deadline = setTimeout(() => controller.abort(new Error('Tylina MCP control timed out')), 120_000)
    const bodyDeadline = setTimeout(() => controller.abort(new Error('Tylina MCP request body timed out')), 10_000)
    try {
      let requestValue: unknown
      try {
        requestValue = JSON.parse(await readBoundedBody(request))
      } catch {
        writeJson(response, 400, { ok: false, error: 'Invalid JSON request' })
        return
      }
      clearTimeout(bodyDeadline)
      const controlRequest = normalizeControlRequest(requestValue)
      if (!controlRequest) {
        writeJson(response, 400, { ok: false, error: 'Invalid control request' })
        return
      }
      try {
        // File commands use the canonical editor and durability owners; views own no file transaction.
        // Neither should wait behind compilation or exports in this queue.
        const result = controlRequest.kind === 'get-workspace-snapshot' || controlRequest.kind === 'file-command' || controlRequest.kind === 'presenter-control' || controlRequest.kind === 'get-view-state' || controlRequest.kind === 'set-view' || controlRequest.kind === 'get-editor-context' || controlRequest.kind === 'get-current-main-file' ||
          controlRequest.kind === 'request-edit-review' || controlRequest.kind === 'get-edit-review' ||
          controlRequest.kind === 'list-managed-skills' ||
          controlRequest.kind === 'read-managed-skill-resource' ||
          controlRequest.kind === 'inspect-package' ||
          controlRequest.kind === 'list-templates' ||
          controlRequest.kind === 'inspect-template'
          ? await executeControlRequest(session, controlRequest, controller.signal)
          : await executeSessionMutation(
              session,
              () => executeControlRequest(session, controlRequest, controller.signal)
            )
        writeJson(response, 200, { ok: true, result })
      } catch (error) {
        writeJson(response, 409, { ok: false, error: formatError(error) })
      }
    } finally {
      clearTimeout(deadline)
      clearTimeout(bodyDeadline)
      response.off('close', disconnected)
      controller.signal.removeEventListener('abort', cancelled)
      activeRequests.delete(controller)
      session.requests.delete(controller)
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
    request: TylinaMcpAppControlRequest, signal?: AbortSignal
  ): Promise<TylinaMcpAppControlResult> {
    signal?.throwIfAborted()
    const { rootPath, workspaceIdentityPath } = session
    if (request.kind === 'list-managed-skills') {
      if (!managedSkills) return { kind: 'list-managed-skills', skills: [] }
      return {
        kind: 'list-managed-skills',
        skills: (await managedSkills.listActive(workspaceIdentityPath)).map((skill) => ({
          id: skill.id,
          scope: skill.scope,
          path: `${skill.scope}/${skill.id}/SKILL.md`,
          description: skill.description
        }))
      }
    }
    if (request.kind === 'read-managed-skill-resource') {
      if (!managedSkills) throw new Error('Managed Skills are unavailable')
      const reader = createSkillResourceReader({
        read: (path) => managedSkills.readResource(workspaceIdentityPath, path)
      })
      return {
        kind: 'read-managed-skill-resource',
        result: await reader({ path: request.path })
      }
    }
    if (request.kind === 'inspect-package') {
      if (!packages) throw new Error('Tylina package inspection is unavailable')
      return {
        kind: 'inspect-package',
        result: await packages.inspectPackage({
          spec: request.spec,
          include: request.include,
          ...(request.path === undefined ? {} : { path: request.path })
        }, signal)
      }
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
    if (request.kind === 'materialize-template') {
      if (!templates) throw new Error('Tylina template registry is unavailable')
      const active = await rendererControl.request({
        requestId: randomUUID(),
        workspaceIdentityPath,
        kind: 'get-current-main-file'
      }, signal)
      if (active.kind !== 'get-current-main-file') {
        throw new Error('Tylina did not confirm the active workspace')
      }
      signal?.throwIfAborted()
      return {
        kind: 'materialize-template',
        result: await templates.materializeTemplate({
          spec: request.spec,
          workspaceRootPath: rootPath,
          ...(request.destination === undefined
            ? {}
            : { destination: request.destination })
        })
      }
    }
    const requestBase = {
      requestId: randomUUID(),
      workspaceIdentityPath
    }
    if (request.kind === 'request-edit-review' || request.kind === 'get-edit-review') {
      if (!rendererControl.revokeReviewSession) throw new Error('Reviewed editing is unavailable in this host')
      session.hasReviewRequests = true
      return rendererControl.request({ ...requestBase, ...request, generation: session.generation }, signal)
    }
    if (request.kind === 'get-workspace-snapshot') return rendererControl.request({ ...requestBase, ...request }, signal)
    if (request.kind === 'file-command') return rendererControl.request({ ...requestBase, ...request }, signal)
    if (request.kind === 'presenter-control' || request.kind === 'get-view-state' || request.kind === 'set-view') return rendererControl.request({ ...requestBase, ...request }, signal)
    if (request.kind === 'get-editor-context') return rendererControl.request({ ...requestBase, kind: 'get-editor-context' }, signal)
    if (request.kind === 'get-current-main-file') {
      const result = await rendererControl.request({
        ...requestBase,
        kind: 'get-current-main-file'
      }, signal)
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
    signal?.throwIfAborted()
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
      }, signal)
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
    signal?.throwIfAborted()
    const rendererRequest: TylinaMcpRendererRequest = {
      ...base,
      kind: 'export-document',
      format: request.format,
      destinationPath,
      destinationRelativePath: request.destination,
      overwrite: request.overwrite,
      ppi: request.ppi
    }
    const result = await rendererControl.request(rendererRequest, signal)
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

  function revokeSession(token: string): void {
    const session = sessions.get(token)
    sessions.delete(token)
    if (session?.hasReviewRequests) rendererControl.revokeReviewSession?.(session.generation)
    for (const controller of session?.requests ?? []) {
      controller.abort(new Error('Tylina MCP connection revoked'))
    }
  }

  function pruneSessions(currentTime: number): void {
    for (const [token, session] of sessions) {
      if (session.expiresAt <= currentTime) revokeSession(token)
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
    request: TylinaMcpAppControlRequest, signal?: AbortSignal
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
        signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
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
    async requestEditReview(request, signal) {
      const result = await execute({ ...request, kind: 'request-edit-review' }, signal)
      if (result.kind !== 'request-edit-review') throw new Error('Tylina did not return a proposal ID')
      return result
    },
    async getEditReview(proposalId, signal) {
      const result = await execute({ kind: 'get-edit-review', proposalId }, signal)
      if (result.kind !== 'get-edit-review') throw new Error('Tylina did not return review status')
      return result
    },
    async getWorkspaceSnapshot(request, signal) {
      const result = await execute(request, signal)
      if (result.kind !== 'get-workspace-snapshot') throw new Error('Tylina returned the wrong workspace snapshot result')
      return result.snapshot
    },
    async fileCommand(request, signal) {
      const result = await execute(request, signal)
      if (result.kind !== 'file-command') throw new Error('Tylina returned the wrong file command result')
      return result.data
    },
    async presenterControl(command, signal) {
      const result = await execute({ kind: 'presenter-control', command }, signal)
      if (result.kind !== 'presenter-control') throw new Error('Tylina returned the wrong presenter result')
      return result
    },
    async getViewState(signal) {
      const result = await execute({ kind: 'get-view-state' }, signal)
      if (result.kind !== 'get-view-state') throw new Error('Tylina returned the wrong view result')
      return result
    },
    async setView(change, signal) {
      const result = await execute({ kind: 'set-view', change }, signal)
      if (result.kind !== 'set-view') throw new Error('Tylina returned the wrong view result')
      return result
    },
    async getEditorContext(signal) {
      const result = await execute({ kind: 'get-editor-context' }, signal)
      if (result.kind !== 'get-editor-context') throw new Error('Tylina returned the wrong context result')
      return result
    },
    async getCurrentMainFile(signal) {
      const result = await execute({ kind: 'get-current-main-file' }, signal)
      if (result.kind !== 'get-current-main-file') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result
    },
    async setMainFile({ mainFile }, signal) {
      const result = await execute({ kind: 'set-main-file', mainFile }, signal)
      if (result.kind !== 'set-main-file') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result
    },
    async exportDocument(request, signal) {
      const result = await execute({ kind: 'export-document', ...request }, signal)
      if (result.kind !== 'export-document') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result
    },
    async listManagedSkills() {
      const result = await execute({ kind: 'list-managed-skills' })
      if (result.kind !== 'list-managed-skills') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result.skills
    },
    async readManagedSkillResource(path) {
      const result = await execute({ kind: 'read-managed-skill-resource', path })
      if (result.kind !== 'read-managed-skill-resource') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result.result
    },
    async inspectPackage(request, signal) {
      const result = await execute({ kind: 'inspect-package', ...request }, signal)
      if (result.kind !== 'inspect-package') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result.result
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
    },
    async materializeTemplate(request) {
      const result = await execute({ kind: 'materialize-template', ...request })
      if (result.kind !== 'materialize-template') {
        throw new Error('Tylina MCP control returned the wrong result kind')
      }
      return result.result
    }
  }
}

function normalizeControlRequest(value: unknown): TylinaMcpAppControlRequest | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (candidate.kind === 'request-edit-review' || candidate.kind === 'get-edit-review') return normalizeReviewedEditRequest(candidate)
  if (candidate.kind === 'get-workspace-snapshot') return normalizeWorkspaceInspectionRequest(candidate)
  if (candidate.kind === 'file-command') return normalizeWorkspaceFileCommand(candidate)
  if (candidate.kind === 'presenter-control') {
    const command = normalizePresenterControlRequest(candidate.command)
    return command ? { kind: 'presenter-control', command } : null
  }
  if (candidate.kind === 'get-view-state') return { kind: 'get-view-state' }
  if (candidate.kind === 'set-view') {
    const change = normalizeTylinaViewChange(candidate.change)
    return change ? { kind: 'set-view', change } : null
  }
  if (candidate.kind === 'get-editor-context') return { kind: 'get-editor-context' }
  if (candidate.kind === 'get-current-main-file') {
    return { kind: 'get-current-main-file' }
  }
  const managedSkillRequest = normalizeManagedSkillControlRequest(candidate)
  if (managedSkillRequest) return managedSkillRequest
  const packageRequest = normalizeTylinaMcpPackageControlRequest(candidate)
  if (packageRequest) return packageRequest
  const templateRequest = normalizeTylinaMcpTemplateControlRequest(candidate)
  if (templateRequest) return templateRequest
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
  const singleFile = isTylinaMcpSingleFileExportFormat(format)
  const extension = tylinaMcpExportExtension(format)
  if (singleFile && extname(destinationPath).toLocaleLowerCase() !== `.${extension}`) {
    throw new Error(`${extension.toUpperCase()} export destination must end in .${extension}`)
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
  if (singleFile ? !metadata.isFile() : !metadata.isDirectory()) {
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
  const managedSkillResult = normalizeManagedSkillControlResult(value)
  if (managedSkillResult) return managedSkillResult
  const packageResult = normalizeTylinaMcpPackageControlResult(value)
  if (packageResult) return packageResult
  const templateResult = normalizeTylinaMcpTemplateControlResult(value)
  if (templateResult) return templateResult
  const response = normalizeTylinaMcpRendererResponse({
    requestId: 'control-client',
    ok: true,
    result: value
  })
  if (response?.ok && response.result) return response.result
  throw new Error('Tylina MCP control returned an invalid result')
}

function isExportFormat(value: unknown): value is TylinaMcpExportFormat {
  return typeof value === 'string' &&
    TYLINA_MCP_EXPORT_FORMATS.some((format) => format === value)
}

function writeJson(response: ServerResponse, status: number, value: object): void {
  if (response.destroyed || response.writableEnded) return
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(value))
}

function formatError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.slice(0, 8_192)
}
