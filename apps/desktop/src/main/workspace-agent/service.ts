import type {
  RequestPermissionRequest,
  RequestPermissionResponse
} from '@agentclientprotocol/sdk'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'

import {
  isCanonicalVirtualWorkspaceRelativePath
} from '@tylina/editor-host/virtual-workspace-path'
import {
  WORKSPACE_AGENT_CHANNELS,
  normalizeWorkspaceAgentCursor,
  normalizeWorkspaceAgentId,
  normalizeWorkspaceAgentPath,
  normalizeWorkspaceAgentPrompt,
  normalizeWorkspaceAgentPromptAttachments,
  type CreateWorkspaceAgentRequest,
  type WorkspaceAgentAuthenticateRequest,
  type WorkspaceAgentCatalog,
  type WorkspaceAgentDeleteSessionRequest,
  type WorkspaceAgentEvent,
  type WorkspaceAgentListSessionsRequest,
  type WorkspaceAgentListSessionsResponse,
  type WorkspaceAgentPermissionResponse,
  type WorkspaceAgentPromptRequest,
  type WorkspaceAgentRestoreSessionRequest,
  type WorkspaceAgentRestoreSessionResponse,
  type WorkspaceAgentSessionConfigOption,
  type WorkspaceAgentSessionDescriptor,
  type WorkspaceAgentSessionRequest,
  type WorkspaceAgentSessionStatus,
  type WorkspaceAgentSetConfigOptionRequest
} from '@tylina/editor-host/workspace-agent'
import {
  normalizeWorkspaceAgentSkillInvocation
} from '@tylina/editor-host/workspace-agent-skills'
import { resolveWorkspaceRuntimeCwd } from '../workspace-runtime/cwd'
import {
  AcpAuthenticationRequiredError,
  type AcpRuntime,
  type AcpRuntimeCallbacks
} from './acp-runtime'
import {
  isWorkspaceAgentConfigValueAvailable,
  projectWorkspaceAgentConfigOptions
} from './config-options'
import {
  appendWorkspaceAgentReplayEvent,
  createWorkspaceAgentReplayBuffer,
  projectWorkspaceAgentStoredSessions,
  type WorkspaceAgentReplayBuffer
} from './session-history'
import {
  createWorkspaceAgentSessionListCoordinator,
  type WorkspaceAgentSessionListCoordinator
} from './session-list-coordinator'
import {
  copyWorkspaceAgentSessionDescriptor
} from './session-descriptor'
import {
  createWorkspaceAgentCompletionVerifier,
  WorkspaceAgentCompletionVerificationError,
  type WorkspaceAgentCompletionVerifier
} from './completion-verifier'
import {
  createWorkspaceAgentPromptContent,
  summarizeWorkspaceAgentAttachment
} from './prompt-content'
import {
  deleteListedWorkspaceAgentSession
} from './session-deletion'
import {
  formatWorkspaceAgentError,
  normalizeWorkspaceAgentAuthMethod,
  normalizeWorkspaceAgentEventId
} from './event-values'
import {
  resolveWorkspaceAgentMainFilePath
} from './tylina-mcp-launch'
import {
  handleWorkspaceAgentSessionUpdate,
  type WorkspaceAgentEventPayload
} from './session-updates'

const MAX_EVENT_TITLE_LENGTH = 500

interface AgentOwner {
  id: number
  isDestroyed(): boolean
  send(channel: string, ...args: unknown[]): void
  once(event: 'destroyed', listener: () => void): unknown
}

interface PendingPermission {
  optionIds: Set<string>
  resolve(response: RequestPermissionResponse): void
}

interface OwnedAgentSession {
  descriptor: WorkspaceAgentSessionDescriptor
  owner: AgentOwner
  runtime: AcpRuntime
  mainFilePath: string | null
  agentSessionId: string | null
  openTarget:
    | { kind: 'new' }
    | { kind: 'restore'; agentSessionId: string }
    | { kind: 'resume'; agentSessionId: string }
  runtimeGeneration: number
  isClosed: boolean
  isPromptRunning: boolean
  isConfigUpdating: boolean
  sessionListCoordinator: WorkspaceAgentSessionListCoordinator
  configOptions: WorkspaceAgentSessionConfigOption[]
  listedSessions: Map<string, { cwd: string }>
  replayBuffer: WorkspaceAgentReplayBuffer | null
  sequence: number
  pendingPermissions: Map<string, PendingPermission>
  completionVerifier: WorkspaceAgentCompletionVerifier
}

export type CreateWorkspaceAgentRuntime = (
  options: {
    agentId: string
    cwd: string
    workspaceIdentityPath: string
    mainFilePath: string | null
    callbacks: AcpRuntimeCallbacks
  }
) => Promise<AcpRuntime>

export interface WorkspaceAgentService {
  listAgents(): Promise<WorkspaceAgentCatalog>
  create(
    owner: AgentOwner,
    request: CreateWorkspaceAgentRequest
  ): Promise<WorkspaceAgentSessionDescriptor>
  listSessions(
    owner: AgentOwner,
    request: WorkspaceAgentListSessionsRequest
  ): Promise<WorkspaceAgentListSessionsResponse>
  restoreSession(
    owner: AgentOwner,
    request: WorkspaceAgentRestoreSessionRequest
  ): Promise<WorkspaceAgentRestoreSessionResponse>
  deleteSession(
    owner: AgentOwner,
    request: WorkspaceAgentDeleteSessionRequest
  ): Promise<void>
  reconnect(
    owner: AgentOwner,
    request: WorkspaceAgentSessionRequest
  ): Promise<WorkspaceAgentSessionDescriptor>
  authenticate(owner: AgentOwner, request: WorkspaceAgentAuthenticateRequest): Promise<void>
  prompt(owner: AgentOwner, request: WorkspaceAgentPromptRequest): Promise<void>
  cancel(owner: AgentOwner, request: WorkspaceAgentSessionRequest): Promise<void>
  close(owner: AgentOwner, request: WorkspaceAgentSessionRequest): Promise<void>
  setConfigOption(
    owner: AgentOwner,
    request: WorkspaceAgentSetConfigOptionRequest
  ): Promise<void>
  respondPermission(
    owner: AgentOwner,
    request: WorkspaceAgentPermissionResponse
  ): void
  dispose(): Promise<void>
}

export function createWorkspaceAgentService({
  createRuntime,
  listAgents,
  defaultAgentId,
  homePath = homedir(),
  draftsDirPath, skillsRootPath
}: {
  createRuntime: CreateWorkspaceAgentRuntime
  listAgents: () => Promise<WorkspaceAgentCatalog>
  defaultAgentId: string | null
  homePath?: string
  draftsDirPath?: string
  skillsRootPath?: string
}): WorkspaceAgentService {
  const sessions = new Map<string, OwnedAgentSession>()
  const deletingSessions = new Set<string>()
  const ownerSessionIds = new Map<number, Set<string>>()
  const observedOwnerIds = new Set<number>()

  return {
    listAgents,

    async create(owner, request) {
      const requestedPath = normalizeWorkspaceAgentPath(request?.workspaceRootPath)
      if (!requestedPath) throw new Error('ACP workspace path is invalid')
      const requestedAgentId = request?.agentId == null
        ? defaultAgentId
        : normalizeWorkspaceAgentId(request.agentId)
      if (!requestedAgentId) throw new Error('ACP agent selection is invalid')
      const cwd = resolveWorkspaceRuntimeCwd(requestedPath, homePath, draftsDirPath)
      const mainFileRelativePath = normalizeMainFileRelativePath(
        request?.mainFileRelativePath
      )
      const mainFilePath = resolveWorkspaceAgentMainFilePath({
        cwd,
        relativePath: mainFileRelativePath
      })
      const session = await createOwnedSession({
        owner,
        agentId: requestedAgentId,
        requestedPath,
        cwd,
        mainFilePath,
        openTarget: { kind: 'new' },
        captureReplay: false
      })
      return copyWorkspaceAgentSessionDescriptor(session.descriptor)
    },

    async listSessions(owner, request) {
      const session = requireOwnedSession(owner, request?.sessionId)
      if (!session.runtime.sessionCapabilities.listSessions) {
        throw new Error('ACP agent does not support listing sessions')
      }
      const normalizedCursor = request?.cursor == null
        ? undefined
        : normalizeWorkspaceAgentCursor(request.cursor)
      if (request?.cursor != null && !normalizedCursor) {
        throw new Error('ACP session list cursor is invalid')
      }
      const cursor = normalizedCursor ?? undefined
      const runtime = session.runtime
      const runtimeGeneration = session.runtimeGeneration
      return session.sessionListCoordinator.run(cursor ?? '', async () => {
        const response = await runtime.listSessions(
          session.descriptor.cwd,
          cursor
        )
        if (
          session.isClosed ||
          session.runtime !== runtime ||
          session.runtimeGeneration !== runtimeGeneration
        ) {
          throw new Error('Workspace agent session is unavailable')
        }
        const openSessionIds = new Map(
          [...sessions.values()]
            .filter((candidate) =>
              candidate.owner.id === owner.id &&
              candidate.agentSessionId !== null &&
              !candidate.isClosed
            )
            .map((candidate) => [
              candidate.agentSessionId as string,
              candidate.descriptor.id
            ])
        )
        const projected = projectWorkspaceAgentStoredSessions({
          sessions: response.sessions,
          expectedCwd: session.descriptor.cwd,
          openSessionIds
        })
        if (!cursor) session.listedSessions.clear()
        for (const candidate of projected) {
          session.listedSessions.set(candidate.agentSessionId, {
            cwd: candidate.cwd
          })
        }
        return {
          sessions: projected.map(({ cwd: _cwd, ...candidate }) => candidate),
          nextCursor: response.nextCursor
            ? normalizeWorkspaceAgentCursor(response.nextCursor)
            : null,
          canRestore: session.runtime.sessionCapabilities.loadSession ||
            session.runtime.sessionCapabilities.resumeSession,
          restoresHistory: session.runtime.sessionCapabilities.loadSession,
          canDelete: session.runtime.sessionCapabilities.deleteSession
        }
      })
    },

    async restoreSession(owner, request) {
      const sourceSession = requireOwnedSession(owner, request?.sourceSessionId)
      const agentSessionId = normalizeWorkspaceAgentId(request?.agentSessionId)
      const listedSession = agentSessionId
        ? sourceSession.listedSessions.get(agentSessionId)
        : null
      if (!agentSessionId || !listedSession) {
        throw new Error('ACP session is not available in the current list')
      }
      const existing = [...sessions.values()].find((candidate) =>
        candidate.owner.id === owner.id &&
        candidate.agentSessionId === agentSessionId &&
        !candidate.isClosed
      )
      if (existing) {
        return {
          status: 'already-open',
          sessionId: existing.descriptor.id
        }
      }
      if (
        !sourceSession.runtime.sessionCapabilities.loadSession &&
        !sourceSession.runtime.sessionCapabilities.resumeSession
      ) {
        throw new Error('ACP agent does not support restoring sessions')
      }
      const session = await createOwnedSession({
        owner,
        agentId: sourceSession.descriptor.agentId,
        requestedPath: sourceSession.descriptor.workspaceRootPath,
        cwd: listedSession.cwd,
        mainFilePath: sourceSession.mainFilePath,
        openTarget: { kind: 'restore', agentSessionId },
        captureReplay: true
      })
      const replayEvents = session.replayBuffer?.events ?? []
      session.replayBuffer = null
      return {
        status: 'restored',
        descriptor: copyWorkspaceAgentSessionDescriptor(session.descriptor),
        replayEvents
      }
    },

    async deleteSession(owner, request) {
      const sourceSession = requireOwnedSession(owner, request?.sourceSessionId)
      await deleteListedWorkspaceAgentSession({
        sourceSessionId: sourceSession.descriptor.id,
        requestedAgentSessionId: request?.agentSessionId,
        canDelete: sourceSession.runtime.sessionCapabilities.deleteSession,
        hasListedSession: (id) => sourceSession.listedSessions.has(id),
        isOpen: (id) => [...sessions.values()].some((candidate) =>
          candidate.owner.id === owner.id &&
          candidate.agentSessionId === id &&
          !candidate.isClosed
        ),
        pendingDeletions: deletingSessions,
        deleteSession: async (id) => {
          await sourceSession.runtime.deleteSession(id)
          sourceSession.listedSessions.delete(id)
        }
      })
    },

    async reconnect(owner, request) {
      const session = requireOwnedSession(owner, request?.sessionId)
      const agentSessionId = session.agentSessionId
      if (
        !session.descriptor.disconnected ||
        !session.descriptor.reconnectable ||
        !agentSessionId
      ) {
        throw new Error('Workspace agent session cannot be reconnected')
      }
      const previousRuntime = session.runtime
      session.runtimeGeneration += 1
      const generation = session.runtimeGeneration
      session.openTarget = { kind: 'resume', agentSessionId }
      session.isPromptRunning = false
      session.isConfigUpdating = false
      session.sessionListCoordinator =
        createWorkspaceAgentSessionListCoordinator()
      cancelPendingPermissions(session)
      updateSessionState(session, 'connecting')
      resetSessionCapabilities(session)

      let nextRuntime: AcpRuntime | null = null
      try {
        nextRuntime = await createRuntime({
          agentId: session.descriptor.agentId,
          cwd: session.descriptor.cwd,
          workspaceIdentityPath: session.descriptor.workspaceRootPath,
          mainFilePath: session.mainFilePath,
          callbacks: createSessionRuntimeCallbacks(() => session, generation)
        })
        if (session.isClosed || session.runtimeGeneration !== generation) {
          await nextRuntime.close()
          throw new Error('Workspace agent session is unavailable')
        }
        session.runtime = nextRuntime
        updateRuntimeDescriptor(session, nextRuntime)
        if (!nextRuntime.sessionCapabilities.resumeSession) {
          throw new Error('ACP agent no longer supports resuming sessions')
        }
        void previousRuntime.close().catch(() => undefined)
        await openSession(session, true)
        return copyWorkspaceAgentSessionDescriptor(session.descriptor)
      } catch (error) {
        if (nextRuntime) await nextRuntime.close().catch(() => undefined)
        if (!session.isClosed && session.runtimeGeneration === generation) {
          const reconnectable = Boolean(
            session.agentSessionId &&
            (nextRuntime?.sessionCapabilities.resumeSession ??
              session.descriptor.capabilities.resumeSession)
          )
          updateSessionState(
            session,
            'error',
            formatWorkspaceAgentError(error),
            null,
            { disconnected: true, reconnectable }
          )
        }
        throw error
      }
    },

    async authenticate(owner, request) {
      const session = requireOwnedSession(owner, request?.sessionId)
      const methodId = normalizeWorkspaceAgentId(request?.methodId)
      if (
        !methodId ||
        !session.descriptor.authMethods.some((method) => method.id === methodId)
      ) {
        throw new Error('ACP authentication method is unavailable')
      }
      updateSessionState(session, 'connecting')
      try {
        await session.runtime.authenticate(methodId)
        await openSession(session, true)
      } catch (error) {
        if (error instanceof AcpAuthenticationRequiredError) {
          updateSessionState(session, 'auth-required')
          return
        }
        updateSessionState(session, 'error', formatWorkspaceAgentError(error))
        throw error
      }
    },

    async prompt(owner, request) {
      const session = requireOwnedSession(owner, request?.sessionId)
      const prompt = normalizeWorkspaceAgentPrompt(request?.prompt)
      if (!prompt) throw new Error('ACP prompt is empty or too large')
      const attachments = request?.attachments == null
        ? []
        : normalizeWorkspaceAgentPromptAttachments(request.attachments)
      if (!attachments) {
        throw new Error('ACP prompt attachments are invalid or too large')
      }
      const skill = request?.skill == null
        ? null
        : normalizeWorkspaceAgentSkillInvocation(request.skill)
      if (request?.skill != null && !skill) {
        throw new Error('ACP built-in Skill is invalid')
      }
      if (session.descriptor.status !== 'ready' || session.isPromptRunning) {
        throw new Error('ACP session is not ready for another prompt')
      }
      session.isPromptRunning = true
      let content
      try {
        content = await createWorkspaceAgentPromptContent({
          cwd: session.descriptor.cwd,
          prompt,
          skill, skillsRootPath,
          attachments
        })
      } catch (error) {
        session.isPromptRunning = false
        throw error
      }
      if (session.isClosed) {
        session.isPromptRunning = false
        throw new Error('Workspace agent session is unavailable')
      }
      const promptGeneration = session.runtimeGeneration
      const runningPrompt = session.completionVerifier.run(
        (nextContent) => session.runtime.prompt(nextContent),
        content
      )
      sendEvent(session, {
        type: 'user-message',
        text: prompt,
        skill,
        attachments: attachments.map(summarizeWorkspaceAgentAttachment)
      })
      updateSessionState(session, 'running')
      void runningPrompt.then(
        (stopReason) => {
          if (
            session.isClosed ||
            session.runtimeGeneration !== promptGeneration ||
            session.descriptor.disconnected
          ) return
          session.isPromptRunning = false
          cancelPendingPermissions(session)
          updateSessionState(session, 'ready', null, stopReason)
        },
        (error) => {
          if (
            session.isClosed ||
            session.runtimeGeneration !== promptGeneration ||
            session.descriptor.disconnected
          ) return
          session.isPromptRunning = false
          cancelPendingPermissions(session)
          updateSessionState(
            session,
            'ready',
            formatWorkspaceAgentError(error),
            null,
            {
              disconnected: false,
              reconnectable: false,
              promptRetryable:
                !(error instanceof WorkspaceAgentCompletionVerificationError)
            }
          )
        }
      )
    },

    async cancel(owner, request) {
      const session = requireOwnedSession(owner, request?.sessionId)
      if (!session.isPromptRunning) return
      updateSessionState(session, 'cancelling')
      cancelPendingPermissions(session)
      await session.runtime.cancel()
    },

    async close(owner, request) {
      const session = requireOwnedSession(owner, request?.sessionId)
      await closeSession(session, true)
    },

    async setConfigOption(owner, request) {
      const session = requireOwnedSession(owner, request?.sessionId)
      const configId = normalizeWorkspaceAgentId(request?.configId)
      const option = configId
        ? session.configOptions.find((candidate) => candidate.id === configId)
        : null
      if (
        !option ||
        !isWorkspaceAgentConfigValueAvailable(option, request?.value)
      ) {
        throw new Error('ACP session configuration option is unavailable')
      }
      if (session.isConfigUpdating) {
        throw new Error('ACP session configuration is already updating')
      }
      if (option.currentValue === request.value) return
      session.isConfigUpdating = true
      try {
        const configuration = await session.runtime.setConfigOption(
          option.id,
          request.value
        )
        updateSessionConfigOptions(
          session,
          projectWorkspaceAgentConfigOptions(configuration.configOptions),
          true
        )
      } finally {
        session.isConfigUpdating = false
      }
    },

    respondPermission(owner, request) {
      const session = requireOwnedSession(owner, request?.sessionId)
      const requestId = normalizeWorkspaceAgentId(request?.requestId)
      if (!requestId) throw new Error('ACP permission request is invalid')
      const pending = session.pendingPermissions.get(requestId)
      if (!pending) return
      const optionId = request.optionId === null
        ? null
        : normalizeWorkspaceAgentId(request.optionId)
      if (optionId !== null && (!optionId || !pending.optionIds.has(optionId))) {
        throw new Error('ACP permission option is unavailable')
      }
      session.pendingPermissions.delete(requestId)
      pending.resolve(optionId === null
        ? { outcome: { outcome: 'cancelled' } }
        : { outcome: { outcome: 'selected', optionId } })
    },

    async dispose() {
      await Promise.all([...sessions.values()].map((session) => closeSession(session, false)))
      ownerSessionIds.clear()
      observedOwnerIds.clear()
    }
  }

  async function createOwnedSession({
    owner,
    agentId,
    requestedPath,
    cwd,
    mainFilePath,
    openTarget,
    captureReplay
  }: {
    owner: AgentOwner
    agentId: string
    requestedPath: string
    cwd: string
    mainFilePath: string | null
    openTarget: OwnedAgentSession['openTarget']
    captureReplay: boolean
  }): Promise<OwnedAgentSession> {
    const localSessionId = randomUUID()
    const runtimeGeneration = 1
    let session: OwnedAgentSession | null = null
    const runtime = await createRuntime({
      agentId,
      cwd,
      workspaceIdentityPath: requestedPath,
      mainFilePath,
      callbacks: createSessionRuntimeCallbacks(
        () => session,
        runtimeGeneration
      )
    })
    session = {
      descriptor: {
        id: localSessionId,
        agentSessionId: null,
        agentId,
        title: runtime.agentName,
        workspaceRootPath: requestedPath,
        cwd,
        agentName: runtime.agentName,
        protocolVersion: runtime.protocolVersion,
        status: 'connecting',
        disconnected: false,
        reconnectable: false,
        authMethods: runtime.authMethods.flatMap(
          normalizeWorkspaceAgentAuthMethod
        ),
        capabilities: { ...runtime.sessionCapabilities },
        configOptions: [],
        commands: [],
        usage: null,
        restoration: null
      },
      owner,
      runtime,
      mainFilePath,
      agentSessionId:
        openTarget.kind === 'restore' ? openTarget.agentSessionId : null,
      openTarget,
      runtimeGeneration,
      isClosed: false,
      isPromptRunning: false,
      isConfigUpdating: false,
      sessionListCoordinator: createWorkspaceAgentSessionListCoordinator(),
      configOptions: [],
      listedSessions: new Map(),
      replayBuffer: captureReplay
        ? createWorkspaceAgentReplayBuffer()
        : null,
      sequence: 0,
      pendingPermissions: new Map(),
      completionVerifier: createWorkspaceAgentCompletionVerifier()
    }
    addSession(session)
    try {
      await openSession(session, false)
      finalizeSessionRestoration(session)
      return session
    } catch (error) {
      await closeSession(session, false)
      throw error
    }
  }

  function createSessionRuntimeCallbacks(
    getSession: () => OwnedAgentSession | null,
    generation: number
  ): AcpRuntimeCallbacks {
    const getCurrentSession = (): OwnedAgentSession | null => {
      const session = getSession()
      return session &&
        !session.isClosed &&
        session.runtimeGeneration === generation
        ? session
        : null
    }
    return {
      onUpdate(update) {
        const session = getCurrentSession()
        if (!session) return
        if (session.isPromptRunning) session.completionVerifier.observe(update)
        if (
          update.sessionUpdate === 'user_message_chunk' &&
          session.isPromptRunning
        ) {
          return
        }
        handleWorkspaceAgentSessionUpdate(
          update,
          {
            send: (event) => sendEvent(session, event),
            setTitle: (title) => {
              session.descriptor.title = title || session.descriptor.agentName
              sendEvent(session, { type: 'session-info', title })
            },
            setConfigOptions: (options) =>
              updateSessionConfigOptions(session, options, true),
            setCommands: (commands) => {
              session.descriptor.commands = commands
              sendEvent(session, { type: 'commands', commands })
            },
            setUsage: (usage) => {
              session.descriptor.usage = usage
              sendEvent(session, { type: 'usage', usage })
            }
          },
          {
            cwd: session.descriptor.cwd,
            workspaceRootPath: session.descriptor.workspaceRootPath
          }
        )
      },
      onUnexpectedExit(message) {
        const session = getCurrentSession()
        if (!session) return
        session.isPromptRunning = false
        session.isConfigUpdating = false
        session.sessionListCoordinator =
          createWorkspaceAgentSessionListCoordinator()
        cancelPendingPermissions(session)
        updateSessionState(
          session,
          'error',
          formatWorkspaceAgentError(message),
          null,
          {
            disconnected: true,
            reconnectable: Boolean(
              session.agentSessionId &&
              session.runtime.sessionCapabilities.resumeSession
            )
          }
        )
      },
      requestPermission(request) {
        const session = getCurrentSession()
        return session
          ? requestSessionPermission(session, request)
          : Promise.resolve({ outcome: { outcome: 'cancelled' } })
      }
    }
  }

  async function openSession(
    session: OwnedAgentSession,
    notifyConfig: boolean
  ): Promise<void> {
    try {
      const opened = session.openTarget.kind === 'new'
        ? await session.runtime.startSession(session.descriptor.cwd)
        : session.openTarget.kind === 'restore'
          ? await session.runtime.restoreSession(
              session.openTarget.agentSessionId,
              session.descriptor.cwd
            )
          : await session.runtime.resumeSession(
              session.openTarget.agentSessionId,
              session.descriptor.cwd
            )
      session.agentSessionId = opened.sessionId
      session.descriptor.agentSessionId = opened.sessionId
      updateSessionConfigOptions(
        session,
        projectWorkspaceAgentConfigOptions(opened.configOptions),
        notifyConfig
      )
      updateSessionState(session, 'ready')
      if (
        opened.restoration !== 'new' &&
        session.openTarget.kind !== 'resume'
      ) {
        session.descriptor.restoration = {
          mode: opened.restoration,
          truncated: session.replayBuffer?.truncated ?? false
        }
        sendEvent(session, {
          type: 'session-restoration',
          restoration: session.descriptor.restoration
        })
      }
    } catch (error) {
      if (error instanceof AcpAuthenticationRequiredError) {
        updateSessionState(session, 'auth-required')
        return
      }
      throw error
    }
  }

  function updateRuntimeDescriptor(
    session: OwnedAgentSession,
    runtime: AcpRuntime
  ): void {
    session.descriptor.agentName = runtime.agentName
    session.descriptor.protocolVersion = runtime.protocolVersion
    session.descriptor.authMethods = runtime.authMethods.flatMap(
      normalizeWorkspaceAgentAuthMethod
    )
    session.descriptor.capabilities = { ...runtime.sessionCapabilities }
  }

  function resetSessionCapabilities(session: OwnedAgentSession): void {
    session.listedSessions.clear()
    updateSessionConfigOptions(session, [], true)
    session.descriptor.commands = []
    sendEvent(session, { type: 'commands', commands: [] })
    session.descriptor.usage = null
    sendEvent(session, { type: 'usage', usage: null })
    sendEvent(session, { type: 'plan', entries: [] })
  }

  function finalizeSessionRestoration(session: OwnedAgentSession): void {
    const restoration = session.descriptor.restoration
    const replayBuffer = session.replayBuffer
    if (!restoration || !replayBuffer) return
    restoration.truncated = replayBuffer.truncated
    for (let index = replayBuffer.events.length - 1; index >= 0; index -= 1) {
      const event = replayBuffer.events[index]
      if (event?.type !== 'session-restoration') continue
      event.restoration = { ...restoration }
      break
    }
  }

  function addSession(session: OwnedAgentSession): void {
    sessions.set(session.descriptor.id, session)
    const sessionIds = ownerSessionIds.get(session.owner.id) ?? new Set<string>()
    sessionIds.add(session.descriptor.id)
    ownerSessionIds.set(session.owner.id, sessionIds)
    if (observedOwnerIds.has(session.owner.id)) return
    observedOwnerIds.add(session.owner.id)
    session.owner.once('destroyed', () => {
      const ownedIds = ownerSessionIds.get(session.owner.id)
      if (ownedIds) {
        for (const sessionId of [...ownedIds]) {
          const owned = sessions.get(sessionId)
          if (owned) void closeSession(owned, false)
        }
      }
      ownerSessionIds.delete(session.owner.id)
      observedOwnerIds.delete(session.owner.id)
    })
  }

  async function closeSession(
    session: OwnedAgentSession,
    notifyRenderer: boolean
  ): Promise<void> {
    if (session.isClosed) return
    const shouldCancelPrompt = session.isPromptRunning
    session.isClosed = true
    session.isPromptRunning = false
    cancelPendingPermissions(session)
    sessions.delete(session.descriptor.id)
    const sessionIds = ownerSessionIds.get(session.owner.id)
    sessionIds?.delete(session.descriptor.id)
    if (sessionIds?.size === 0) ownerSessionIds.delete(session.owner.id)
    if (notifyRenderer) updateSessionState(session, 'closed')
    if (shouldCancelPrompt) {
      await session.runtime.cancel().catch(() => undefined)
    }
    await session.runtime.close()
  }

  function requireOwnedSession(
    owner: AgentOwner,
    sessionIdValue: unknown
  ): OwnedAgentSession {
    const sessionId = normalizeWorkspaceAgentId(sessionIdValue)
    const session = sessionId ? sessions.get(sessionId) : null
    if (!session || session.owner.id !== owner.id || session.isClosed) {
      throw new Error('Workspace agent session is unavailable')
    }
    return session
  }

  function requestSessionPermission(
    session: OwnedAgentSession,
    request: RequestPermissionRequest
  ): Promise<RequestPermissionResponse> {
    if (session.isClosed) {
      return Promise.resolve({ outcome: { outcome: 'cancelled' } })
    }
    const requestId = randomUUID()
    const options = request.options.flatMap((option) => {
      const id = normalizeWorkspaceAgentId(option.optionId)
      return id
        ? [{
            id,
            name: option.name.slice(0, MAX_EVENT_TITLE_LENGTH),
            kind: option.kind
          }]
        : []
    })
    if (options.length === 0) {
      return Promise.resolve({ outcome: { outcome: 'cancelled' } })
    }
    sendEvent(session, {
      type: 'permission',
      requestId,
      toolCallId: normalizeWorkspaceAgentEventId(request.toolCall.toolCallId),
      title: (request.toolCall.title ?? 'Agent action').slice(0, MAX_EVENT_TITLE_LENGTH),
      kind: request.toolCall.kind ?? null,
      options
    })
    return new Promise((resolve) => {
      session.pendingPermissions.set(requestId, {
        optionIds: new Set(options.map((option) => option.id)),
        resolve
      })
    })
  }

  function cancelPendingPermissions(session: OwnedAgentSession): void {
    for (const pending of session.pendingPermissions.values()) {
      pending.resolve({ outcome: { outcome: 'cancelled' } })
    }
    session.pendingPermissions.clear()
  }
}

function normalizeMainFileRelativePath(
  value: unknown
): string | null {
  if (value == null) return null
  if (
    typeof value !== 'string' ||
    !isCanonicalVirtualWorkspaceRelativePath(value)
  ) {
    throw new Error('ACP main file path is invalid')
  }
  return value
}

function updateSessionConfigOptions(
  session: OwnedAgentSession,
  options: WorkspaceAgentSessionConfigOption[],
  notifyRenderer: boolean
): void {
  session.configOptions = options
  session.descriptor.configOptions = options
  if (notifyRenderer) {
    sendEvent(session, { type: 'config-options', options })
  }
}

function updateSessionState(
  session: OwnedAgentSession,
  status: WorkspaceAgentSessionStatus,
  error: string | null = null,
  stopReason: string | null = null,
  connection: {
    disconnected: boolean
    reconnectable: boolean
    promptRetryable?: boolean
  } = {
    disconnected: false,
    reconnectable: false,
    promptRetryable: false
  }
): void {
  session.descriptor.status = status
  session.descriptor.disconnected = connection.disconnected
  session.descriptor.reconnectable = connection.reconnectable
  sendEvent(session, {
    type: 'session-state',
    status,
    error,
    stopReason,
    disconnected: connection.disconnected,
    reconnectable: connection.reconnectable,
    promptRetryable: connection.promptRetryable ?? false
  })
}

function sendEvent(
  session: OwnedAgentSession,
  event: WorkspaceAgentEventPayload
): void {
  session.sequence += 1
  const nextEvent = {
    ...event,
    sessionId: session.descriptor.id,
    sequence: session.sequence
  } as WorkspaceAgentEvent
  if (session.replayBuffer) {
    appendWorkspaceAgentReplayEvent(session.replayBuffer, nextEvent)
    return
  }
  if (session.owner.isDestroyed()) return
  session.owner.send(WORKSPACE_AGENT_CHANNELS.event, nextEvent)
}
