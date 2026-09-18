import type { WorkspaceAgentApi, WorkspaceAgentEvent } from '@tylina/editor-host/workspace-agent'
import type { DocumentToolControlApi, TylinaMcpRendererRequest, TylinaMcpRendererResult } from '@tylina/editor-host/tylina-mcp-control'
import type { TylinaMcpIntelligence } from '@tylina/agent-tools/ports'
import type { ReadTylinaMcpSkillResource } from '@tylina/agent-tools/skills'
import type { CoreSkillResourceEntry } from '@tylina/agent-tools/core-skill-collection'
import type { BrowserWorkspaceStore } from '../workspace/store'
import type { createBrowserLifecycle } from '../lifecycle'
import { createEvent } from '../events'
import type { BrowserAgentTemplates } from './templates'
import type { ManagedSkillService } from '@tylina/agent-tools/managed-skills'
import type { createBrowserAgentPackages } from './packages'

export interface BrowserAgentOptions {
  resolveFiles?: import('@tylina/document-intelligence/protocol').WorkerTransportOptions['resolveFiles']
  resolveDirectory?: (rootPath: string, path: string, signal?: AbortSignal) => Promise<void>
  storageName: string
  store: BrowserWorkspaceStore
  lifecycle: ReturnType<typeof createBrowserLifecycle>
  intelligence: TylinaMcpIntelligence
  readSkillResource: ReadTylinaMcpSkillResource
  listSkillResources(): Promise<CoreSkillResourceEntry[]>
  managedSkills: ManagedSkillService
  templates: BrowserAgentTemplates
  packages: ReturnType<typeof createBrowserAgentPackages>
  pdfOcrRuntimeAssets: import('@tylina/document-formats/ingestion').PdfOcrRuntimeAssets
  showSettings(): void
  download(name: string, bytes: Uint8Array<ArrayBuffer>, mimeType: string): void
  workspaceLabel(rootPath: string): string
}
export function createBrowserAgent(options: BrowserAgentOptions) {
  const events = createEvent<WorkspaceAgentEvent>(), catalog = createEvent(), show = createEvent(), panel = createEvent<boolean>()
  let control: ((request: TylinaMcpRendererRequest, signal?: AbortSignal) => Promise<TylinaMcpRendererResult>) | null = null
  let loaded: Promise<ReturnType<typeof import('./service')['createBrowserAgentService']>> | null = null
  let disposed = false
  const controlRequest = async (request: TylinaMcpRendererRequest, signal?: AbortSignal) => {
    if (disposed || !control) throw new Error('The editor is not ready for this action')
    signal?.throwIfAborted()
    return control(request, signal)
  }
  const load = () => {
    if (disposed) return Promise.reject(new Error('The Agent was closed'))
    return loaded ??= import('./service').then(({ createBrowserAgentService }) => {
      if (disposed) throw new Error('The Agent was closed')
      return createBrowserAgentService({ ...options, emit: events.emit, changed: catalog.emit,
        control: controlRequest })
    }).catch((error) => { loaded = null; throw error })
  }
  const documentToolControl: DocumentToolControlApi = {
    onRequest(handler) { control = handler; return () => { if (control === handler) control = null } }
  }
  const api: WorkspaceAgentApi = {
    configuration: { agentProcesses: false, mcpProcesses: false },
    savedSessions: {
      list: async (request) => (await load()).savedSessions.list(request),
      open: async (request) => (await load()).savedSessions.open(request),
      remove: async (request) => (await load()).savedSessions.remove(request),
      restoreLast: async (request) => (await load()).savedSessions.restoreLast(request),
      remember: async (request) => (await load()).savedSessions.remember(request)
    },
    modelConnections: {
      list: async () => (await load()).connections.list(),
      save: async (input) => (await load()).connections.save(input),
      remove: async (id) => (await load()).connections.remove(id),
      forgetKey: async (id) => (await load()).connections.forgetKey(id),
      models: async (input, signal) => (await load()).connections.models(input, signal),
      onChanged: catalog.subscribe
    },
    managedSkills: options.managedSkills,
    listAgents: async () => (await load()).api.listAgents(),
    listConfiguredAgents: async () => [], listConfiguredMcpServers: async () => [],
    saveConfiguredAgent: unavailable, removeConfiguredAgent: unavailable,
    saveConfiguredMcpServer: unavailable, removeConfiguredMcpServer: unavailable, testMcpServerConnection: unavailable,
    testAgentConnection: async (request) => (await load()).api.testAgentConnection(request),
    create: async (request) => (await load()).api.create(request),
    listSessions: async (request) => (await load()).api.listSessions(request),
    restoreSession: async (request) => (await load()).api.restoreSession(request),
    deleteSession: async (request) => (await load()).api.deleteSession(request),
    downloadSessionLog: async (request) => (await load()).api.downloadSessionLog(request),
    reconnect: async (request) => (await load()).api.reconnect(request),
    authenticate: async (request) => (await load()).api.authenticate(request),
    prompt: async (request) => (await load()).api.prompt(request),
    cancel: async (request) => (await load()).api.cancel(request),
    close: async (request) => (await load()).api.close(request),
    setConfigOption: async (request) => (await load()).api.setConfigOption(request),
    respondPermission: async () => { throw new Error('No browser Agent permission request is pending') },
    onEvent: events.subscribe, onCatalogChanged: catalog.subscribe, onMcpServersChanged: () => () => undefined,
    onSetPanelOpen: panel.subscribe, onShow: show.subscribe
  }
  return { api, documentToolControl, show: show.emit, setPanelOpen: panel.emit,
    async openTools(rootPath: string, signal: AbortSignal) {
      const { createBrowserWorkspaceTools } = await import('./tools')
      if (disposed) throw new Error('The editor was closed')
      return createBrowserWorkspaceTools({ ...options, control: controlRequest }, rootPath, signal)
    },
    dispose() { disposed = true; control = null; void loaded?.then((service) => service.dispose()).catch(() => undefined); events.clear(); catalog.clear(); show.clear(); panel.clear() } }
}
async function unavailable(): Promise<never> { throw new Error('This browser does not run local Agent or MCP processes') }
