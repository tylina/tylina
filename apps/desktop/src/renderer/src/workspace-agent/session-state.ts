import type {
  WorkspaceAgentEvent,
  WorkspaceAgentPromptAttachment,
  WorkspaceAgentSessionDescriptor
} from '../../../shared/workspace-agent'
import type {
  WorkspaceAgentSkillId
} from '../../../shared/workspace-agent-skills'
import type {
  WorkspaceAgentDocumentContext
} from './document-context-model'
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
  documentContext: WorkspaceAgentDocumentContext | null
  dismissedDocumentContextEntryKeys: string[]
  pendingConfigOptionId: string | null
  isReconnecting: boolean
  localError: string | null
}

export interface WorkspaceAgentSessionCollection {
  sessions: WorkspaceAgentConversationState[]
  activeSessionId: string | null
}

export const EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION:
  WorkspaceAgentSessionCollection = {
    sessions: [],
    activeSessionId: null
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
    documentContext,
    dismissedDocumentContextEntryKeys: [],
    pendingConfigOptionId: null,
    isReconnecting: false,
    localError: null
  }
}

export function addWorkspaceAgentSession(
  collection: WorkspaceAgentSessionCollection,
  session: WorkspaceAgentConversationState
): WorkspaceAgentSessionCollection {
  return {
    sessions: [
      ...collection.sessions.filter(
        (candidate) => candidate.descriptor.id !== session.descriptor.id
      ),
      session
    ],
    activeSessionId: session.descriptor.id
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
  return { ...collection, activeSessionId: sessionId }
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
  if (collection.activeSessionId !== sessionId) {
    return { ...collection, sessions }
  }
  return {
    sessions,
    activeSessionId:
      sessions[Math.min(removedIndex, sessions.length - 1)]?.descriptor.id ?? null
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
    const view = sessionEvents.reduce(
      (nextView, event) => reduceWorkspaceAgentView(nextView, {
        type: 'event',
        event
      }),
      session.view
    )
    const pendingConfigOptionId = sessionEvents.some(
      (event) => event.type === 'config-options'
    )
      ? null
      : session.pendingConfigOptionId
    if (
      view === session.view &&
      pendingConfigOptionId === session.pendingConfigOptionId
    ) {
      return session
    }
    didChange = true
    return { ...session, view, pendingConfigOptionId }
  })
  return didChange ? { ...collection, sessions } : collection
}

export function getActiveWorkspaceAgentSession(
  collection: WorkspaceAgentSessionCollection
): WorkspaceAgentConversationState | null {
  return collection.sessions.find(
    (session) => session.descriptor.id === collection.activeSessionId
  ) ?? null
}
