import type { WorkspaceAgentApi, WorkspaceAgentEvent, WorkspaceAgentSessionDescriptor } from '@tylina/editor-host/workspace-agent'
import type { TylinaMcpRendererRequest, TylinaMcpRendererResult } from '@tylina/editor-host/tylina-mcp-control'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { createTylinaMcpToolService } from '@tylina/agent-tools/tools'
import { createMemoryMcpWorkspaceSnapshot } from '@tylina/agent-tools/memory-snapshot'
import { createTylinaToolRegistry } from '@tylina/agent-tools/catalog'
import { createTylinaMcpSessionInstructions } from '@tylina/agent-tools/instructions'
import { loadCoreSkillInstructions } from '@tylina/agent-tools/skills'
import { sha256 } from '@tylina/agent-tools/crypto'
import { createAgentConnections } from './connections'
import { createAgentSessionStorage, repairInterruptedSession, type StoredAgentSession } from './storage'
import { appendJournal, journalEvent, type JournalEntry } from './journal'
import { createAgentWorkspace } from './workspace'
import { createBrowserAgentPrompt } from './prompt'
import { registerAgentFileTools } from './files'
import { createAgentExport } from './export'
import { createAgentTemplateTools } from './templates'
import { createModelHttp, ModelHttpError } from './http'
import { runAgentTurn } from './turn'
import type { BrowserAgentOptions } from './index'
import type { ChatToolCall } from './protocol'

interface Session {
  data: StoredAgentSession
  descriptor: WorkspaceAgentSessionDescriptor
  sequence: number
  running: Promise<void> | null
  controller: AbortController | null
  failedAuthenticationScope: AbortSignal | null
}
type ServiceApi = Pick<WorkspaceAgentApi, 'listAgents' | 'testAgentConnection' | 'create' | 'listSessions' |
  'restoreSession' | 'deleteSession' | 'reconnect' | 'authenticate' | 'prompt' | 'cancel' | 'close' | 'setConfigOption'>
export function createBrowserAgentService(options: BrowserAgentOptions & {
  emit(event: WorkspaceAgentEvent): void
  changed(): void
  control(request: TylinaMcpRendererRequest): Promise<TylinaMcpRendererResult>
}) {
  const http = createModelHttp(), accounts = createAgentConnections(options.storageName, http)
  const storage = createAgentSessionStorage(options.storageName), sessions = new Map<string, Session>()
  const lifetime = new AbortController()
  const stopAccounts = accounts.api.onChanged(() => {
    options.changed()
    void accounts.api.list().then((entries) => {
      for (const session of sessions.values()) {
        if (session.running || session.descriptor.status === 'closed') continue
        const connected = entries.some((entry) => entry.id === session.data.connectionId && entry.hasKey)
        state(session, connected && (!session.failedAuthenticationScope || session.failedAuthenticationScope.aborted) ? 'ready' : 'auth-required')
      }
    }).catch(() => undefined)
  })
  const workspace = (rootPath: string) => createAgentWorkspace(rootPath, options.store, options.lifecycle)
  const requireSession = (id: string) => {
    lifetime.signal.throwIfAborted()
    const session = sessions.get(id)
    if (!session || session.descriptor.status === 'closed') throw new Error('The Agent session is closed')
    return session
  }
  const state = (session: Session, status: WorkspaceAgentSessionDescriptor['status'], error: string | null = null, stopReason: string | null = null) => {
    session.descriptor.status = status
    options.emit({ type: 'session-state', sessionId: session.descriptor.id, sequence: ++session.sequence,
      status, error, stopReason, disconnected: false, reconnectable: false, promptRetryable: error !== null })
  }
  const record = (session: Session, entry: JournalEntry) => {
    appendJournal(session.data.journal, entry)
    options.emit(journalEvent(entry, session.descriptor.id, ++session.sequence))
  }
  const save = (session: Session) => {
    session.data.updatedAt = Date.now()
    return storage.save(session.data)
  }
  const connect = async (data: StoredAgentSession): Promise<Session> => {
    const connection = accounts.connection(data.connectionId)
    const models = await http.models(connection, AbortSignal.any([lifetime.signal, connection.signal]))
    if (!models.includes(data.model)) {
      if (!models.includes(connection.model)) throw new Error('The saved model is not available from this API. Choose an available model for this connection in Settings.')
      data.model = connection.model
    }
    lifetime.signal.throwIfAborted()
    const descriptor: WorkspaceAgentSessionDescriptor = {
      id: crypto.randomUUID(), agentSessionId: data.id, agentId: data.connectionId, title: data.title,
      workspaceRootPath: data.rootPath, cwd: data.rootPath, workspaceLabel: options.workspaceLabel(data.rootPath), agentName: connection.name, protocolVersion: 1,
      status: 'ready', disconnected: false, reconnectable: false,
      authMethods: [{ id: 'api-key', name: 'API Key', description: 'Configure this model connection in Settings' }],
      capabilities: { listSessions: true, loadSession: true, resumeSession: true, deleteSession: true },
      configOptions: [{ id: 'model', name: 'Model', description: null, category: 'model', type: 'select',
        currentValue: data.model, options: models.map((value) => ({ type: 'option', value, name: value, description: null })) }],
      commands: [], usage: null, restoration: null
    }
    const session: Session = { data, descriptor, sequence: 0, running: null, controller: null, failedAuthenticationScope: null }
    sessions.set(descriptor.id, session)
    return session
  }
  const run = async (session: Session, request: Parameters<WorkspaceAgentApi['prompt']>[0], controller: AbortController) => {
    const connection = accounts.connection(session.data.connectionId), files = workspace(session.data.rootPath)
    const prompt = createBrowserAgentPrompt(request, files.snapshot())
    const signal = AbortSignal.any([controller.signal, lifetime.signal, connection.signal])
    const turnId = crypto.randomUUID()
    session.data.outcome = { status: 'running', error: null }
    state(session, 'running')
    let failure: unknown = null
    try {
      signal.throwIfAborted()
      if (!session.data.messages.length) {
        const core = await loadCoreSkillInstructions(options.readSkillResource)
        signal.throwIfAborted()
        session.data.messages.push({ role: 'system', content: createTylinaMcpSessionInstructions(core, 'memory') +
          '\nThis Agent runs in a browser. It has no shell or local process runtime. Use the available workspace and document tools. Never invent execution results.' })
      }
      session.data.messages.push({ role: 'user', content: prompt.content })
      record(session, { kind: 'user', id: turnId, text: prompt.text, skill: prompt.skill, attachments: prompt.attachments })
      if (session.data.title === 'New conversation') {
        session.data.title = session.descriptor.title = prompt.text.slice(0, 80)
        options.emit({ type: 'session-info', sessionId: session.descriptor.id, sequence: ++session.sequence, title: session.data.title })
      }
      await save(session)
      let modified = false
      const rootPath = session.data.rootPath
      const documentTools = createTylinaMcpToolService({ rootPath, mainFilePath: files.snapshot().mainFilePath,
        intelligence: options.intelligence, sha256, readSkillResource: options.readSkillResource,
        loadSnapshot: (request) => createMemoryMcpWorkspaceSnapshot(files.snapshot(), request),
        appControl: {
          ...createAgentTemplateTools(options.templates, files, signal, () => { modified = true }),
          async getCurrentMainFile() {
            const current = files.snapshot()
            return { kind: 'get-current-main-file', mainFile: current.mainFilePath ? createWorkspacePathRelative({ rootPath, path: current.mainFilePath }) : null }
          },
          async setMainFile({ mainFile }) {
            signal.throwIfAborted()
            const result = await options.control({ kind: 'set-main-file', requestId: crypto.randomUUID(), workspaceIdentityPath: rootPath, mainFileRelativePath: mainFile })
            if (result.kind !== 'set-main-file') throw new Error('The editor returned an invalid main-file result')
            return result
          },
          async exportDocument(request) {
            const result = await createAgentExport(files, options.control, signal)(request)
            modified = true
            return result
          }
        }
      })
      const registry = createTylinaToolRegistry(documentTools)
      registerAgentFileTools(registry, files, () => { modified = true })
      const toolIds = new WeakMap<ChatToolCall, string>()
      try {
        await runAgentTurn({ http, connection, request: { model: session.data.model,
          ...(connection.thinking === 'default' ? {} : { thinking: { type: connection.thinking } }) },
          messages: session.data.messages, tools: registry, signal, images: connection.images, checkpoint: () => save(session),
          emit(event) {
            if (event.type === 'delta' && event.delta.kind !== 'tool') {
              record(session, { kind: 'message', id: `${turnId}:${event.response}:${event.delta.kind}`,
                role: event.delta.kind === 'reasoning' ? 'thought' : 'agent', text: event.delta.text })
            } else if (event.type === 'tool') {
              let id = toolIds.get(event.call)
              if (!id) { id = crypto.randomUUID(); toolIds.set(event.call, id) }
              const tool = registry.tools().find((tool) => tool.name === event.call.function.name)
              record(session, { kind: 'tool', id, name: tool?.annotations.title ?? event.call.function.name,
                input: event.call.function.arguments, edit: tool?.annotations.readOnlyHint === false,
                status: event.status === 'running' ? 'in_progress' : event.status,
                output: event.result?.content.filter((content) => content.type === 'text').map((content) => content.text).join('\n').slice(0, 256 * 1024) })
            } else if (event.type === 'verification') {
              record(session, { kind: 'message', id: crypto.randomUUID(), role: 'thought', text: event.instruction })
            }
          },
          async verifyCompletion() {
            if (!modified) return null
            const before = files.snapshot()
            const validation = await documentTools.validateDocument()
            signal.throwIfAborted()
            const current = files.snapshot()
            if (JSON.stringify([before.files, before.resources, before.mainFilePath]) !== JSON.stringify([current.files, current.resources, current.mainFilePath])) {
              return 'The workspace changed while final compilation was pending. Inspect and validate the current document before completing.'
            }
            return validation.valid ? null : `The current workspace does not compile: ${JSON.stringify(validation).slice(0, 8192)}. Fix it and validate again.`
          }
        })
      } finally { documentTools.dispose() }
    } catch (error) {
      if (!signal.aborted) failure = error
    } finally {
      session.controller = null
      session.data.outcome = { status: failure ? 'failed' : signal.aborted ? 'cancelled' : 'completed',
        error: failure ? (failure instanceof Error ? failure.message : 'The Agent request failed').slice(0, 8192) : null }
      try { await save(session) } catch (error) { failure ??= error }
    }
    const needsAuthentication = failure instanceof ModelHttpError && [401, 403].includes(failure.status)
    session.failedAuthenticationScope = needsAuthentication ? connection.signal : null
    const connected = (await accounts.api.list()).some((entry) => entry.id === session.data.connectionId && entry.hasKey)
    state(session, connected && !needsAuthentication ? 'ready' : 'auth-required', failure ? failure instanceof Error ? failure.message : 'The Agent request failed' : null,
      failure ? null : signal.aborted ? 'cancelled' : 'end_turn')
    // Once accepted, the session event owns failure and explicit retry. Rejecting as well
    // would restore an already-sent prompt and display the same failure twice.
  }
  const api: ServiceApi = {
    async listAgents() { return { defaultAgentId: null, agents: (await accounts.api.list()).filter((entry) => entry.hasKey).map((entry) => ({
      id: entry.id, name: entry.name, description: entry.model, source: 'configured' as const, launchHint: new URL(entry.baseUrl).origin })) } },
    async testAgentConnection({ agentId }) {
      const connection = accounts.connection(agentId)
      const models = await http.models(connection, AbortSignal.any([connection.signal, lifetime.signal]))
      if (!models.includes(connection.model)) throw new Error('This model is not available from the configured API')
      return { agentName: connection.name, protocolVersion: 1, authenticationRequired: false }
    },
    async create({ workspaceRootPath, agentId }) {
      if (!agentId) throw new Error('Choose a model connection before creating a conversation')
      workspace(workspaceRootPath).snapshot()
      const connection = accounts.connection(agentId)
      const data: StoredAgentSession = { version: 1, revision: 0, id: crypto.randomUUID(), rootPath: workspaceRootPath, connectionId: agentId,
        title: 'New conversation', model: connection.model, updatedAt: Date.now(), outcome: { status: 'idle', error: null }, messages: [], journal: [] }
      const session = await connect(data)
      try { await save(session) } catch (error) { sessions.delete(session.descriptor.id); throw error }
      return structuredClone(session.descriptor)
    },
    async listSessions({ sessionId, cursor }) {
      const session = requireSession(sessionId), entries = await storage.list(session.data.rootPath, session.data.connectionId)
      const offset = cursor ? entries.findIndex((entry) => entry.id === cursor) + 1 : 0
      if (cursor && offset === 0) throw new Error('Refresh the conversation list before continuing')
      return { sessions: entries.slice(offset, offset + 50).map((entry) => ({ agentSessionId: entry.id,
        title: entry.title, updatedAt: new Date(entry.updatedAt).toISOString(),
        localSessionId: [...sessions.values()].find((session) => session.data.id === entry.id)?.descriptor.id ?? null })),
      nextCursor: offset + 50 < entries.length ? entries[offset + 49].id : null, canRestore: true, restoresHistory: true, canDelete: true }
    },
    async restoreSession({ sourceSessionId, agentSessionId }) {
      const source = requireSession(sourceSessionId), existing = [...sessions.values()].find((session) => session.data.id === agentSessionId)
      if (existing) return { status: 'already-open', sessionId: existing.descriptor.id }
      const data = await storage.read(agentSessionId)
      if (!data || data.rootPath !== source.data.rootPath || data.connectionId !== source.data.connectionId) throw new Error('The conversation is not available in this workspace')
      if (repairInterruptedSession(data)) await storage.save(data)
      const previousModel = data.model
      const session = await connect(data)
      if (data.model !== previousModel) {
        try { await save(session) }
        catch (error) { sessions.delete(session.descriptor.id); throw error }
      }
      session.descriptor.restoration = { mode: 'loaded', truncated: false }
      const replayEvents = data.journal.map((entry) => journalEvent(entry, session.descriptor.id, ++session.sequence))
      replayEvents.push({ type: 'session-state', sessionId: session.descriptor.id, sequence: ++session.sequence,
        status: 'ready', error: data.outcome.error, stopReason: data.outcome.status === 'cancelled' ? 'cancelled' : null,
        disconnected: false, reconnectable: false, promptRetryable: false })
      return { status: 'restored', descriptor: structuredClone(session.descriptor), replayEvents }
    },
    async deleteSession({ sourceSessionId, agentSessionId }) {
      const source = requireSession(sourceSessionId), data = await storage.read(agentSessionId)
      if (!data || data.rootPath !== source.data.rootPath || data.connectionId !== source.data.connectionId) throw new Error('This conversation belongs to another workspace')
      if ([...sessions.values()].some((session) => session.data.id === agentSessionId)) throw new Error('Close this conversation before deleting it')
      await storage.remove(agentSessionId)
    },
    async reconnect({ sessionId }) { const session = requireSession(sessionId); accounts.connection(session.data.connectionId); return structuredClone(session.descriptor) },
    async authenticate({ sessionId }) {
      const session = requireSession(sessionId)
      options.showSettings()
      state(session, 'auth-required')
    },
    async prompt(request) {
      const session = requireSession(request.sessionId)
      if (session.running) throw new Error('The Agent is already responding')
      const controller = new AbortController(); session.controller = controller
      const running = Promise.resolve().then(() => run(session, request, controller)); session.running = running
      try { await running } finally { session.running = null; session.controller = null }
    },
    async cancel({ sessionId }) {
      const session = requireSession(sessionId)
      if (!session.running) return
      state(session, 'cancelling'); session.controller?.abort()
      await session.running.catch(() => undefined)
    },
    async close({ sessionId }) {
      const session = requireSession(sessionId)
      session.controller?.abort(); await session.running?.catch(() => undefined)
      state(session, 'closed'); sessions.delete(sessionId)
    },
    async setConfigOption({ sessionId, configId, value }) {
      const session = requireSession(sessionId)
      if (session.running) throw new Error('Stop the response before changing its model')
      const option = session.descriptor.configOptions.find((option) => option.id === configId)
      if (option?.type !== 'select' || typeof value !== 'string' || !option.options.some((item) => item.type === 'option' && item.value === value)) throw new Error('This model selection is unavailable')
      const previous = session.data.model
      session.data.model = value
      try { await save(session) } catch (error) { session.data.model = previous; throw error }
      option.currentValue = value
      options.emit({ type: 'config-options', sessionId, sequence: ++session.sequence, options: structuredClone(session.descriptor.configOptions) })
    }
  }
  return { api, connections: accounts.api,
    dispose() { lifetime.abort(); stopAccounts(); accounts.dispose(); for (const session of sessions.values()) session.controller?.abort(); sessions.clear(); storage.dispose() } }
}
