import { browserFileToolLocations } from './tool-locations'
import { describeTylinaCommandInvocation } from '@tylina/agent-tools/commands'
import { renderToolInvocation } from '@tylina/agent-tools/result-text'
import type { WorkspaceAgentApi, WorkspaceAgentEvent, WorkspaceAgentSessionDescriptor } from '@tylina/editor-host/workspace-agent'
import type { WorkspaceAgentSavedSessionsApi } from '@tylina/editor-host/agent-saved-sessions'
import type { TylinaMcpRendererRequest, TylinaMcpRendererResult } from '@tylina/editor-host/tylina-mcp-control'
import { createTylinaMcpSessionInstructions } from '@tylina/agent-tools/instructions'
import { loadCoreSkillInstructions } from '@tylina/agent-tools/skills'
import { createAgentConnections } from './connections'
import { createAgentSessionStorage, type StoredAgentSession } from './storage'
import { appendJournal, journalEvent, type JournalEntry } from './journal'
import { createAgentWorkspace } from './workspace'
import { createBrowserWorkspaceTools } from './tools'
import { createBrowserAgentPrompt } from './prompt'
import { createModelHttp, ModelHttpError } from '@tylina/agent-harness/http'
import type { runAgentTurn } from './turn'
import type { BrowserAgentOptions } from './index'
import type { ChatToolCall } from '@tylina/agent-harness/protocol'
import { createBrowserAgentUsage, projectBrowserAgentUsage, recordBrowserAgentUsage } from '@tylina/agent-harness/usage'
import { modelRequest, modelSessionConfig, type ReasoningEffort } from '@tylina/agent-harness/session-config'
import { withAgentSessionLock } from './session-lock'
import { createBrowserAgentSessionLog } from './session-log'
import {
  renderAgentToolContent,
  updateRenderedAgentToolImageDelivery
} from '@tylina/agent-harness/tool-result-content'
import { createCanonicalToolInvocation } from './tool-invocation'
import { createAgentCompletionVerifier } from './completion-verifier'
import { getWorkspaceAgentSkillEntrypoint } from '@tylina/editor-host/workspace-agent-skills'
import type { ToolResult } from '@tylina/agent-tools/registry'

interface Session {
  data: StoredAgentSession
  descriptor: WorkspaceAgentSessionDescriptor
  sequence: number
  running: Promise<void> | null
  controller: AbortController | null
  failedAuthenticationScope: AbortSignal | null
}
type ServiceApi = Required<Pick<WorkspaceAgentApi, 'listAgents' | 'testAgentConnection' | 'create' | 'listSessions' |
  'restoreSession' | 'deleteSession' | 'downloadSessionLog' | 'reconnect' | 'authenticate' | 'prompt' |
  'cancel' | 'close' | 'setConfigOption'>>
export function createBrowserAgentService(options: BrowserAgentOptions & {
  emit(event: WorkspaceAgentEvent): void
  changed(): void
  control(request: TylinaMcpRendererRequest, signal?: AbortSignal): Promise<TylinaMcpRendererResult>
}) {
  const http = createModelHttp(), accounts = createAgentConnections(options.storageName, http)
  const storage = createAgentSessionStorage(options.storageName), sessions = new Map<string, Session>()
  const recoveries = new Map<string, Promise<StoredAgentSession | null>>()
  const lifetime = new AbortController()
  const stopAccounts = accounts.api.onChanged(() => {
    options.changed()
    void accounts.api.list().then((entries) => {
      for (const session of sessions.values()) {
        if (session.running || session.descriptor.status === 'closed') continue
        const connection = entries.find((entry) => entry.id === session.data.connectionId)
        const connected = Boolean(connection?.hasKey)
        const models = session.data.modelCatalog?.baseUrl === connection?.baseUrl ? session.data.modelCatalog!.models : [session.data.model]
        session.descriptor.configOptions = config(connection, session.data, models)
        options.emit({ type: 'config-options', sessionId: session.descriptor.id, sequence: ++session.sequence,
          options: structuredClone(session.descriptor.configOptions) })
        state(session, connected && (!session.failedAuthenticationScope || session.failedAuthenticationScope.aborted) ? 'ready' : 'auth-required')
      }
    }).catch(() => undefined)
  })
  const workspace = (rootPath: string) => createAgentWorkspace(rootPath, options.store, options.lifecycle, options.resolveFiles, options.resolveDirectory)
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
  const modelInfo = (connection: Parameters<typeof modelSessionConfig>[0], data: StoredAgentSession) =>
    data.modelCatalog?.baseUrl === connection?.baseUrl ? data.modelCatalog?.details?.find((item) => item.id === data.model) : undefined
  const config = (connection: Parameters<typeof modelSessionConfig>[0], data: StoredAgentSession, models: string[]) =>
    modelSessionConfig(connection, data, models, modelInfo(connection, data))
  const connect = async (data: StoredAgentSession, discover = true): Promise<Session> => {
    data.usage ??= createBrowserAgentUsage(data.messages.length === 0)
    const connection = (await accounts.api.list()).find((entry) => entry.id === data.connectionId)
    const online = discover ? accounts.connection(data.connectionId) : null
    const cached = data.modelCatalog?.baseUrl === connection?.baseUrl ? data.modelCatalog?.models : undefined
    const details = online ? await http.catalog(online, AbortSignal.any([lifetime.signal, online.signal])) : undefined
    const models = details?.map((item) => item.id) ?? cached ?? [data.model]
    if (online) data.modelCatalog = { baseUrl: online.baseUrl, models, details }
    if (!models.includes(data.model) && data.harness !== 'pi') {
      if (!connection || !models.includes(connection.model)) throw new Error('The saved model is not available from this API. Choose an available model for this connection in Settings.')
      data.model = connection.model
    }
    lifetime.signal.throwIfAborted()
    const descriptor: WorkspaceAgentSessionDescriptor = {
      id: crypto.randomUUID(), agentSessionId: data.id, agentId: data.connectionId, title: data.title,
      workspaceRootPath: data.rootPath, cwd: data.rootPath, workspaceLabel: options.workspaceLabel(data.rootPath), agentName: `${data.harness === 'pi' ? 'Pi' : 'AI SDK'} · ${connection?.name ?? 'Model connection'}`, protocolVersion: 1,
      status: connection?.hasKey ? 'ready' : 'auth-required', disconnected: false, reconnectable: false,
      authMethods: [{ id: 'api-key', name: 'API Key', description: 'Configure this model connection in Settings' }],
      capabilities: { listSessions: true, loadSession: true, resumeSession: true, deleteSession: true },
      configOptions: config(connection, data, models),
      commands: [], usage: projectBrowserAgentUsage(data.usage), restoration: null
    }
    const session: Session = { data, descriptor, sequence: 0, running: null, controller: null, failedAuthenticationScope: null }
    sessions.set(descriptor.id, session)
    return session
  }
  const selectionKey = (rootPath: string) => `${options.storageName}:agent-selected:${encodeURIComponent(rootPath)}`
  const listSaved = async (rootPath: string, cursor?: string | null, connectionId?: string) => {
    workspace(rootPath).snapshot()
    const entries = await storage.list(rootPath, connectionId)
    const offset = cursor ? entries.findIndex((entry) => entry.id === cursor) + 1 : 0
    if (cursor && offset === 0) throw new Error('Refresh the conversation list before continuing')
    return { sessions: entries.slice(offset, offset + 50).map((entry) => ({ agentSessionId: entry.id,
      title: entry.title, updatedAt: new Date(entry.updatedAt).toISOString(),
      localSessionId: [...sessions.values()].find((session) => session.data.id === entry.id)?.descriptor.id ?? null })),
    nextCursor: offset + 50 < entries.length ? entries[offset + 49].id : null, canRestore: true, restoresHistory: true, canDelete: true }
  }
  const savedSessions: WorkspaceAgentSavedSessionsApi = {
    list: ({ workspaceRootPath, cursor }) => listSaved(workspaceRootPath, cursor),
    async open({ workspaceRootPath, agentSessionId }) {
      workspace(workspaceRootPath).snapshot()
      const existing = [...sessions.values()].find((session) => session.data.id === agentSessionId && session.data.rootPath === workspaceRootPath)
      if (existing) return { status: 'already-open', sessionId: existing.descriptor.id }
      const recoveryKey = JSON.stringify([agentSessionId, workspaceRootPath])
      let recovery = recoveries.get(recoveryKey)
      if (!recovery) {
        recovery = withAgentSessionLock(options.storageName, agentSessionId,
          async () => {
            const value = await storage.recover(agentSessionId, workspaceRootPath)
            if (value?.harness === 'pi') {
              await (await import('./pi/session')).readBrowserPiConversation(
                options.storageName,
                value
              )
            }
            return value
          }, lifetime.signal)
          .finally(() => recoveries.delete(recoveryKey))
        recoveries.set(recoveryKey, recovery)
      }
      const data = structuredClone(await recovery)
      if (!data || data.rootPath !== workspaceRootPath) throw new Error('The conversation is not available in this workspace')
      // Loading saved history is entirely local. Model discovery happens only when a prompt is sent.
      const session = await connect(data, false)
      session.descriptor.restoration = { mode: 'loaded', truncated: false }
      const replayEvents = data.journal.map((entry) => journalEvent(entry, session.descriptor.id, ++session.sequence))
      replayEvents.push({ type: 'session-state', sessionId: session.descriptor.id, sequence: ++session.sequence,
        status: session.descriptor.status, error: data.outcome.error, stopReason: data.outcome.status === 'cancelled' ? 'cancelled' : null,
        disconnected: false, reconnectable: false, promptRetryable: false })
      return { status: 'restored', descriptor: structuredClone(session.descriptor), replayEvents }
    },
    async remove({ workspaceRootPath, agentSessionId }) {
      workspace(workspaceRootPath).snapshot()
      const data = await storage.read(agentSessionId)
      if (!data || data.rootPath !== workspaceRootPath) throw new Error('This conversation belongs to another workspace')
      if ([...sessions.values()].some((session) => session.data.id === agentSessionId)) throw new Error('Close this conversation before deleting it')
      await withAgentSessionLock(options.storageName, agentSessionId, () => storage.remove(agentSessionId), lifetime.signal)
      if (sessionStorage.getItem(selectionKey(workspaceRootPath)) === agentSessionId) sessionStorage.removeItem(selectionKey(workspaceRootPath))
    },
    async restoreLast({ workspaceRootPath }) {
      workspace(workspaceRootPath).snapshot()
      let id = sessionStorage.getItem(selectionKey(workspaceRootPath))
      if (id === '') return null
      // Older releases saved transcripts without remembering the selected conversation.
      if (id === null) {
        for (const entry of (await storage.list(workspaceRootPath)).slice(0, 50)) {
          const candidate = await storage.read(entry.id)
          if (candidate?.messages.length) { id = candidate.id; break }
        }
      }
      if (!id) return null
      if (!await storage.read(id)) { sessionStorage.removeItem(selectionKey(workspaceRootPath)); return null }
      return savedSessions.open({ workspaceRootPath, agentSessionId: id })
    },
    async remember({ workspaceRootPath, agentSessionId }) {
      if (agentSessionId === null) { sessionStorage.setItem(selectionKey(workspaceRootPath), ''); return }
      if (![...sessions.values()].some((session) => session.data.rootPath === workspaceRootPath && session.data.id === agentSessionId)) return
      sessionStorage.setItem(selectionKey(workspaceRootPath), agentSessionId)
    }
  }
  const run = async (session: Session, request: Parameters<WorkspaceAgentApi['prompt']>[0], controller: AbortController) => {
    const connection = accounts.connection(session.data.connectionId), files = workspace(session.data.rootPath)
    const signal = AbortSignal.any([controller.signal, lifetime.signal, connection.signal])
    const turnId = crypto.randomUUID()
    session.data.outcome = { status: 'running', error: null }
    state(session, 'running')
    let failure: unknown = null
    try {
      signal.throwIfAborted()
      const prompt = await createBrowserAgentPrompt(
        request,
        files.snapshot(),
        options.readSkillResource,
        signal
      )
      signal.throwIfAborted()
      {
        const core = await loadCoreSkillInstructions(options.readSkillResource, signal)
        signal.throwIfAborted()
        session.data.messages = session.data.messages.filter(message => message.role !== 'system')
        session.data.messages.unshift({ role: 'system', content: createTylinaMcpSessionInstructions(core, 'memory') +
          '\nThis Agent runs in a browser. It has no shell or local process runtime. Use the available workspace and document tools. Never invent execution results.' })
      }
      const acceptPrompt = async () => {
        if (session.data.harness !== 'pi') session.data.messages.push({ role: 'user', content: prompt.content })
        record(session, { kind: 'user', id: turnId, text: prompt.text, skill: prompt.skill, attachments: prompt.attachments })
        if (session.data.title === 'New conversation') {
          session.data.title = session.descriptor.title = prompt.text.slice(0, 80)
          options.emit({ type: 'session-info', sessionId: session.descriptor.id, sequence: ++session.sequence, title: session.data.title })
        }
        await save(session)
      }
      const discoverModels = async () => {
        const details = await http.catalog(connection, signal), models = details.map((item) => item.id)
        session.data.modelCatalog = { baseUrl: connection.baseUrl, models, details }
        if (!models.includes(session.data.model) && session.data.harness !== 'pi') {
          if (!models.includes(connection.model)) throw new Error('The saved model is unavailable. Select an available model in Settings.')
          session.data.model = connection.model
        }
        session.descriptor.configOptions = config(connection, session.data, models)
        options.emit({ type: 'config-options', sessionId: session.descriptor.id, sequence: ++session.sequence,
          options: structuredClone(session.descriptor.configOptions) })
        if (!models.includes(session.data.model)) throw new Error('The saved model is unavailable. Choose an available model for this conversation.')
      }
      if (session.data.harness !== 'pi') await acceptPrompt()
      await discoverModels()
      let modified = false
      const { documentTools, registry, operations } = createBrowserWorkspaceTools(
        options,
        session.data.rootPath,
        signal,
        (kind) => {
          if (kind !== 'document') return
          modified = true
        }
      )
      const visualEvidenceRequired = prompt.skill
        ? ['create-or-edit', 'transform-existing'].includes(
            getWorkspaceAgentSkillEntrypoint(prompt.skill.id).intent
          )
        : false
      const completion = createAgentCompletionVerifier({
        requireVisualEvidence: visualEvidenceRequired,
        visualEvidenceAvailable:
          connection.images && modelInfo(connection, session.data)?.images !== false,
        sourceRevision: () => files.sourceIdentity()?.sourceRevision ?? null
      })
      const toolIds = new WeakMap<ChatToolCall, string>()
      const toolHistoryIds = new Map<string, string>()
      const completionEvidence = new Map<string, {
        name: string
        input: unknown
        status: 'completed' | 'failed'
        result?: ToolResult
      }>()
      try {
        const turn: Parameters<typeof runAgentTurn>[0] = { http, connection, request: modelRequest(connection, session.data, modelInfo(connection, session.data)),
          messages: session.data.messages, tools: registry, signal, images: connection.images && modelInfo(connection, session.data)?.images !== false, checkpoint: () => save(session),
          emit(event) {
            if (event.type === 'delta' && event.delta.kind !== 'tool') {
              record(session, { kind: 'message', id: `${turnId}:${event.response}:${event.delta.kind}`,
                role: event.delta.kind === 'reasoning' ? 'thought' : 'agent', text: event.delta.text })
            } else if (event.type === 'tool') {
              let id = toolIds.get(event.call)
              if (!id) {
                id = event.historyId ?? crypto.randomUUID()
                toolIds.set(event.call, id)
                toolHistoryIds.set(event.call.id, id)
              }
              const invocation = parseToolArguments(event.call.function.arguments)
              const hasImage = event.result?.content.some((part) => part.type === 'image') === true
              completion.observeTool(
                event.call.function.name,
                invocation,
                event.status,
                {
                  // A rendered image is only visual evidence after the next
                  // request actually carries its bytes to the model.
                  // A result image is visual evidence only when the current
                  // connection can actually carry image parts to the model.
                  // The provider emits a later image-delivery event when that
                  // request has completed; text-only connections stay false.
                  imageDelivered: hasImage ? false : undefined,
                  result: event.result
                }
              )
              if (event.status !== 'running') {
                const evidence = {
                  name: event.call.function.name,
                  input: invocation,
                  status: event.status,
                  ...(event.result ? { result: event.result } : {})
                } as const
                completionEvidence.set(event.call.id, evidence)
                completionEvidence.set(id, evidence)
              }
              const tool = describeTylinaCommandInvocation(
                event.call.function.name === 'tylina' ? operations : registry,
                event.call.function.name,
                invocation
              )
              const imageDelivery = event.result?.content.some(
                (part) => part.type === 'image'
              ) === true
                ? turn.images ? 'unknown' as const : 'withheld' as const
                : undefined
              record(session, { kind: 'tool', id, name: tool?.title ?? event.call.function.name,
                input: renderToolInvocation(event.call.function.name, invocation),
                invocation: createCanonicalToolInvocation(event.call.function.name, invocation),
                locations: browserFileToolLocations(event.call.function.name, invocation),
                edit: tool?.readOnlyHint === false,
                status: event.status === 'running' ? 'in_progress' : event.status,
                ...(imageDelivery ? { imageDelivery } : {}),
                output: event.result
                  ? renderAgentToolContent(
                      event.result.content,
                      imageDelivery === 'unknown'
                        ? 'pending'
                        : imageDelivery ?? turn.images
                    )
                  : undefined })
            } else if (event.type === 'image-delivery') {
              const historyIds = [
                ...(event.historyIds ?? []),
                ...(event.toolCallIds ?? []).flatMap((toolCallId) => {
                  const historyId = toolHistoryIds.get(toolCallId)
                  return historyId ? [historyId] : []
                })
              ]
              for (const historyId of historyIds) {
                const receipt = session.data.journal.find(
                  (entry) => entry.kind === 'tool' && entry.id === historyId
                )
                if (receipt?.kind === 'tool' && receipt.imageDelivery === 'unknown') {
                  receipt.imageDelivery = 'included'
                  if (receipt.output) {
                    receipt.output = updateRenderedAgentToolImageDelivery(
                      receipt.output,
                      'included'
                    )
                  }
                  record(session, receipt)
                }
                const evidence = completionEvidence.get(historyId)
                if (evidence) {
                  completion.observeTool(evidence.name, evidence.input, evidence.status, {
                    imageDelivered: true,
                    result: evidence.result
                  })
                }
              }
            } else if (event.type === 'verification') {
              record(session, { kind: 'message', id: crypto.randomUUID(), role: 'thought', text: event.instruction })
            } else if (event.type === 'usage') {
              session.data.usage = recordBrowserAgentUsage(session.data.usage!, session.data.model, event.usage)
              session.descriptor.usage = projectBrowserAgentUsage(session.data.usage)
              options.emit({ type: 'usage', sessionId: session.descriptor.id, sequence: ++session.sequence,
                usage: structuredClone(session.descriptor.usage) })
            }
          },
          async verifyCompletion() {
            if (!modified) return null
            return completion.instruction()
          }
        }
        if (session.data.harness === 'pi') {
          await (await import('./pi/session')).runBrowserPiTurn({ ...turn, storageName: options.storageName, data: session.data,
            operations, modelContextWindow: modelInfo(connection, session.data)?.contextWindow,
            prompt: { ...prompt, kind: 'user', id: turnId }, accepted: acceptPrompt })
          session.descriptor.usage = projectBrowserAgentUsage(session.data.usage!)
        } else {
          // AI SDK is retained only for sessions created by older releases.
          // Keep it out of the current Pi entry chunk and load it only when
          // such a legacy session is actually resumed.
          const { runAgentTurn } = await import('./turn')
          await runAgentTurn(turn)
        }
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
        title: 'New conversation', model: connection.model, updatedAt: Date.now(), outcome: { status: 'idle', error: null }, messages: [], journal: [],
        harness: 'pi' }
      const session = await connect(data)
      try { await save(session) } catch (error) { sessions.delete(session.descriptor.id); throw error }
      return structuredClone(session.descriptor)
    },
    async listSessions({ sessionId, cursor }) {
      const session = requireSession(sessionId)
      return listSaved(session.data.rootPath, cursor, session.data.connectionId)
    },
    async restoreSession({ sourceSessionId, agentSessionId }) {
      const source = requireSession(sourceSessionId), data = await storage.read(agentSessionId)
      if (!data || data.rootPath !== source.data.rootPath || data.connectionId !== source.data.connectionId) throw new Error('The conversation is not available in this workspace')
      return savedSessions.open({ workspaceRootPath: source.data.rootPath, agentSessionId })
    },
    async deleteSession({ sourceSessionId, agentSessionId }) {
      const source = requireSession(sourceSessionId), data = await storage.read(agentSessionId)
      if (!data || data.rootPath !== source.data.rootPath || data.connectionId !== source.data.connectionId) throw new Error('This conversation belongs to another workspace')
      return savedSessions.remove({ workspaceRootPath: source.data.rootPath, agentSessionId })
    },
    async downloadSessionLog({ sessionId }) {
      const session = requireSession(sessionId)
      const log = createBrowserAgentSessionLog(session.data)
      options.download(log.filename, new TextEncoder().encode(log.text), 'application/json;charset=utf-8')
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
      const running = withAgentSessionLock(options.storageName, session.data.id, async () => {
        // Reject stale tabs before admitting a durable Pi prompt or emitting accepted UI state.
        const current = await storage.read(session.data.id)
        if (!current) throw new Error('This conversation was deleted in another tab')
        if (current.revision !== session.data.revision) throw new Error('This conversation changed in another tab. Close and reopen it before continuing.')
        await run(session, request, controller)
      },
        AbortSignal.any([controller.signal, lifetime.signal])); session.running = running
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
      if (session.running) throw new Error('Stop the response before changing its settings')
      const option = session.descriptor.configOptions.find((option) => option.id === configId)
      if (option?.type !== 'select' || typeof value !== 'string' || !option.options.some((item) => item.type === 'option' && item.value === value)) throw new Error('This session setting is unavailable')
      await withAgentSessionLock(options.storageName, session.data.id, async () => {
        const previous = { model: session.data.model, reasoningEffort: session.data.reasoningEffort }
        if (configId === 'model') session.data.model = value
        else if (configId === 'reasoning_effort') session.data.reasoningEffort = value as ReasoningEffort
        else throw new Error('Unknown session setting')
        try { await save(session) } catch (error) { Object.assign(session.data, previous); throw error }
      }, lifetime.signal)
      const connection = (await accounts.api.list()).find((entry) => entry.id === session.data.connectionId)
      const models = session.data.modelCatalog?.baseUrl === connection?.baseUrl
        ? session.data.modelCatalog!.models : [session.data.model]
      session.descriptor.configOptions = config(connection, session.data, models)
      options.emit({ type: 'config-options', sessionId, sequence: ++session.sequence, options: structuredClone(session.descriptor.configOptions) })
    }
  }
  return { api, savedSessions, connections: accounts.api,
    dispose() { lifetime.abort(); stopAccounts(); accounts.dispose(); for (const session of sessions.values()) session.controller?.abort(); sessions.clear(); storage.dispose() } }
}

function parseToolArguments(value: string): unknown {
  try { return JSON.parse(value) as unknown } catch { return value }
}
