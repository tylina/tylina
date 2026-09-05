import type {
  WorkspaceAgentEvent,
  WorkspaceAgentPromptAttachment,
  WorkspaceAgentPromptRequest,
  WorkspaceAgentSessionDescriptor
} from '@tylina/editor-host/workspace-agent'
import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'
import type {
  WorkspaceAgentDocumentContext
} from './document-context-model'
import {
  createWorkspaceAgentAutomaticContextState,
  type WorkspaceAgentAutomaticContextState
} from './automatic-context'
import {
  createWorkspaceAgentViewState,
  reduceWorkspaceAgentView,
  type WorkspaceAgentViewState
} from './model'

export interface WorkspaceAgentConversationState {
  descriptor: WorkspaceAgentSessionDescriptor
  view: WorkspaceAgentViewState
  ordinal: number
  prompt: string
  promptSkillId: WorkspaceAgentSkillId | null
  promptAttachments: WorkspaceAgentPromptAttachment[]
  lastPromptRequest: WorkspaceAgentPromptRequest | null
  lastPromptDocumentContextKey: string | null
  canRetryLastPrompt: boolean
  automaticContextState: WorkspaceAgentAutomaticContextState
  documentContext: WorkspaceAgentDocumentContext | null
  dismissedDocumentContextEntryKeys: string[]
  submittedDocumentContextKey: string | null
  pendingConfigOptionId: string | null
  isReconnecting: boolean
  localError: string | null
}

export interface WorkspaceAgentSessionCollection {
  sessions: WorkspaceAgentConversationState[]
  activeSessionId: string | null
  activeSessionIdsByWorkspace: Record<string, string>
}

export interface WorkspaceAgentSessionProjection {
  sessions: WorkspaceAgentConversationState[]
  activeSession: WorkspaceAgentConversationState | null
  activeSessionId: string | null
}

export const EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION:
  WorkspaceAgentSessionCollection = {
    sessions: [],
    activeSessionId: null,
    activeSessionIdsByWorkspace: {}
  }

export function createWorkspaceAgentConversationState(
  descriptor: WorkspaceAgentSessionDescriptor,
  documentContext: WorkspaceAgentDocumentContext | null,
  ordinal = 1,
  replayEvents: WorkspaceAgentEvent[] = []
): WorkspaceAgentConversationState {
  return {
    descriptor,
    view: replayEvents.reduce(
      (view, event) => reduceWorkspaceAgentView(view, {
        type: 'event',
        event
      }),
      createWorkspaceAgentViewState(descriptor)
    ),
    ordinal,
    prompt: '',
    promptSkillId: null,
    promptAttachments: [],
    lastPromptRequest: null,
    lastPromptDocumentContextKey: null,
    canRetryLastPrompt: false,
    automaticContextState: createWorkspaceAgentAutomaticContextState(),
    documentContext,
    dismissedDocumentContextEntryKeys: [],
    submittedDocumentContextKey: null,
    pendingConfigOptionId: null,
    isReconnecting: false,
    localError: null
  }
}

export function addWorkspaceAgentSession(
  collection: WorkspaceAgentSessionCollection,
  session: WorkspaceAgentConversationState
): WorkspaceAgentSessionCollection {
  const workspaceKey = createWorkspacePathKey(
    session.descriptor.workspaceRootPath
  )
  return {
    sessions: [
      ...collection.sessions.filter(
        (candidate) => candidate.descriptor.id !== session.descriptor.id
      ),
      session
    ],
    activeSessionId: session.descriptor.id,
    activeSessionIdsByWorkspace: {
      ...collection.activeSessionIdsByWorkspace,
      [workspaceKey]: session.descriptor.id
    }
  }
}

export function selectWorkspaceAgentSession(
  collection: WorkspaceAgentSessionCollection,
  sessionId: string
): WorkspaceAgentSessionCollection {
  if (
    collection.activeSessionId === sessionId ||
    !collection.sessions.some((session) => session.descriptor.id === sessionId)
  ) {
    return collection
  }
  const session = collection.sessions.find(
    (candidate) => candidate.descriptor.id === sessionId
  )
  if (!session) return collection
  const workspaceKey = createWorkspacePathKey(
    session.descriptor.workspaceRootPath
  )
  return {
    ...collection,
    activeSessionId: sessionId,
    activeSessionIdsByWorkspace: {
      ...collection.activeSessionIdsByWorkspace,
      [workspaceKey]: sessionId
    }
  }
}

export function removeWorkspaceAgentSession(
  collection: WorkspaceAgentSessionCollection,
  sessionId: string
): WorkspaceAgentSessionCollection {
  const removedIndex = collection.sessions.findIndex(
    (session) => session.descriptor.id === sessionId
  )
  if (removedIndex < 0) return collection
  const sessions = collection.sessions.filter(
    (session) => session.descriptor.id !== sessionId
  )
  const removedSession = collection.sessions[removedIndex]!
  const workspaceKey = createWorkspacePathKey(
    removedSession.descriptor.workspaceRootPath
  )
  const workspaceSessions = sessions.filter(
    (session) =>
      createWorkspacePathKey(session.descriptor.workspaceRootPath) ===
      workspaceKey
  )
  const nextWorkspaceSession =
    workspaceSessions.find(
      (session) => collection.sessions.indexOf(session) > removedIndex
    ) ??
    workspaceSessions.at(-1) ??
    null
  const activeSessionIdsByWorkspace = {
    ...collection.activeSessionIdsByWorkspace
  }
  if (
    activeSessionIdsByWorkspace[workspaceKey] === sessionId ||
    !activeSessionIdsByWorkspace[workspaceKey]
  ) {
    if (nextWorkspaceSession) {
      activeSessionIdsByWorkspace[workspaceKey] =
        nextWorkspaceSession.descriptor.id
    } else {
      delete activeSessionIdsByWorkspace[workspaceKey]
    }
  }
  if (collection.activeSessionId !== sessionId) {
    return { ...collection, sessions, activeSessionIdsByWorkspace }
  }
  return {
    sessions,
    activeSessionId: nextWorkspaceSession?.descriptor.id ?? null,
    activeSessionIdsByWorkspace
  }
}

export function updateWorkspaceAgentSession(
  collection: WorkspaceAgentSessionCollection,
  sessionId: string,
  update: (
    session: WorkspaceAgentConversationState
  ) => WorkspaceAgentConversationState
): WorkspaceAgentSessionCollection {
  const index = collection.sessions.findIndex(
    (session) => session.descriptor.id === sessionId
  )
  if (index < 0) return collection
  const current = collection.sessions[index]
  const next = update(current)
  if (next === current) return collection
  const sessions = [...collection.sessions]
  sessions[index] = next
  return { ...collection, sessions }
}

export function reduceWorkspaceAgentSessionEvents(
  collection: WorkspaceAgentSessionCollection,
  events: WorkspaceAgentEvent[]
): WorkspaceAgentSessionCollection {
  const eventsBySessionId = new Map<string, WorkspaceAgentEvent[]>()
  for (const event of events) {
    const sessionEvents = eventsBySessionId.get(event.sessionId)
    if (sessionEvents) sessionEvents.push(event)
    else eventsBySessionId.set(event.sessionId, [event])
  }
  let didChange = false
  const sessions = collection.sessions.map((session) => {
    const sessionEvents = eventsBySessionId.get(session.descriptor.id)
    if (!sessionEvents) return session
    const coalescedEvents = coalesceMessageChunks(sessionEvents)
    const view = coalescedEvents.reduce(
      (nextView, event) => reduceWorkspaceAgentView(nextView, {
        type: 'event',
        event
      }),
      session.view
    )
    const promptRetryState = reducePromptRetryState(session, coalescedEvents)
    const pendingConfigOptionId = coalescedEvents.some(
      (event) => event.type === 'config-options'
    )
      ? null
      : session.pendingConfigOptionId
    if (
      view === session.view &&
      pendingConfigOptionId === session.pendingConfigOptionId &&
      promptRetryState.lastPromptRequest === session.lastPromptRequest &&
      promptRetryState.lastPromptDocumentContextKey ===
        session.lastPromptDocumentContextKey &&
      promptRetryState.canRetryLastPrompt === session.canRetryLastPrompt
    ) {
      return session
    }
    didChange = true
    return {
      ...session,
      view,
      pendingConfigOptionId,
      ...promptRetryState
    }
  })
  return didChange ? { ...collection, sessions } : collection
}

function reducePromptRetryState(
  session: WorkspaceAgentConversationState,
  events: WorkspaceAgentEvent[]
): Pick<
  WorkspaceAgentConversationState,
  | 'lastPromptRequest'
  | 'lastPromptDocumentContextKey'
  | 'canRetryLastPrompt'
> {
  let lastPromptRequest = session.lastPromptRequest
  let lastPromptDocumentContextKey = session.lastPromptDocumentContextKey
  let canRetryLastPrompt = session.canRetryLastPrompt
  for (const event of events) {
    if (event.type !== 'session-state') continue
    if (event.status === 'running' || event.status === 'cancelling') {
      canRetryLastPrompt = false
      continue
    }
    if (event.status !== 'ready') {
      canRetryLastPrompt = false
      continue
    }
    if (event.error && event.promptRetryable === true && lastPromptRequest) {
      canRetryLastPrompt = true
      continue
    }
    if (!event.error || event.promptRetryable !== true) {
      lastPromptRequest = null
      lastPromptDocumentContextKey = null
      canRetryLastPrompt = false
    }
  }
  return {
    lastPromptRequest,
    lastPromptDocumentContextKey,
    canRetryLastPrompt
  }
}

function coalesceMessageChunks(
  events: WorkspaceAgentEvent[]
): WorkspaceAgentEvent[] {
  const coalesced: WorkspaceAgentEvent[] = []
  for (const event of events) {
    const previous = coalesced.at(-1)
    if (
      previous?.type === 'message-chunk' &&
      event.type === 'message-chunk' &&
      previous.role === event.role &&
      previous.messageId === event.messageId
    ) {
      coalesced[coalesced.length - 1] = {
        ...event,
        text: `${previous.text}${event.text}`
      }
      continue
    }
    coalesced.push(event)
  }
  return coalesced
}

export function getActiveWorkspaceAgentSession(
  collection: WorkspaceAgentSessionCollection
): WorkspaceAgentConversationState | null {
  return collection.sessions.find(
    (session) => session.descriptor.id === collection.activeSessionId
  ) ?? null
}

export function getWorkspaceAgentSessions(
  collection: WorkspaceAgentSessionCollection,
  workspaceRootPath: string
): WorkspaceAgentSessionProjection {
  const workspaceKey = createWorkspacePathKey(workspaceRootPath)
  const sessions = collection.sessions.filter(
    (session) =>
      createWorkspacePathKey(session.descriptor.workspaceRootPath) ===
      workspaceKey
  )
  const rememberedSessionId =
    collection.activeSessionIdsByWorkspace[workspaceKey]
  const activeSession =
    sessions.find(
      (session) => session.descriptor.id === rememberedSessionId
    ) ??
    sessions.find(
      (session) => session.descriptor.id === collection.activeSessionId
    ) ??
    sessions.at(-1) ??
    null
  return {
    sessions,
    activeSession,
    activeSessionId: activeSession?.descriptor.id ?? null
  }
}
