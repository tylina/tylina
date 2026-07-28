import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'

import { createWorkspacePathKey } from '../../../shared/workspace-path'
import type {
  WorkspaceAgentApi,
  WorkspaceAgentEvent,
  WorkspaceAgentSessionStatus
} from '../../../shared/workspace-agent'
import { useI18n } from '../app/locale'
import type {
  WorkspaceAgentDocumentContext
} from './document-context-model'
import {
  addWorkspaceAgentSession,
  createWorkspaceAgentConversationState,
  EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION,
  getActiveWorkspaceAgentSession,
  reduceWorkspaceAgentSessionEvents,
  removeWorkspaceAgentSession,
  selectWorkspaceAgentSession,
  updateWorkspaceAgentSession,
  type WorkspaceAgentConversationState,
  type WorkspaceAgentSessionCollection
} from './session-state'

export interface WorkspaceAgentSessionController {
  sessions: WorkspaceAgentConversationState[]
  activeSession: WorkspaceAgentConversationState | null
  activeSessionId: string | null
  isStarting: boolean
  startError: string | null
  startConversation(): Promise<void>
  selectSession(sessionId: string): void
  closeSession(sessionId: string): void
  updateSession(
    sessionId: string,
    update: (
      session: WorkspaceAgentConversationState
    ) => WorkspaceAgentConversationState
  ): void
}

export function useWorkspaceAgentSessions({
  api,
  workspaceRootPath,
  documentContext,
  isActive,
  newConversationRequest,
  onStatusChange
}: {
  api: WorkspaceAgentApi
  workspaceRootPath: string
  documentContext: WorkspaceAgentDocumentContext | null | undefined
  isActive: boolean
  newConversationRequest: number
  onStatusChange(status: WorkspaceAgentSessionStatus | null): void
}): WorkspaceAgentSessionController {
  const { t } = useI18n()
  const [collection, setCollectionState] =
    useState<WorkspaceAgentSessionCollection>(
      EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION
    )
  const [isStarting, setIsStarting] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const collectionRef = useRef(collection)
  const isCreatingRef = useRef(false)
  const creationRef = useRef(0)
  const nextSessionOrdinalRef = useRef(0)
  const isDisposedRef = useRef(false)
  const didActivateRef = useRef(false)
  const previousNewConversationRequestRef = useRef(newConversationRequest)
  const eventQueueRef = useRef<WorkspaceAgentEvent[]>([])
  const eventFrameRef = useRef<number | null>(null)

  const setCollection = useCallback((
    update: (
      collection: WorkspaceAgentSessionCollection
    ) => WorkspaceAgentSessionCollection
  ): void => {
    setCollectionState((current) => {
      const next = update(current)
      collectionRef.current = next
      return next
    })
  }, [])

  const updateSession = useCallback((
    sessionId: string,
    update: (
      session: WorkspaceAgentConversationState
    ) => WorkspaceAgentConversationState
  ): void => {
    setCollection((current) =>
      updateWorkspaceAgentSession(current, sessionId, update)
    )
  }, [setCollection])

  const flushEventQueue = useCallback(() => {
    eventFrameRef.current = null
    const queued = eventQueueRef.current
    eventQueueRef.current = []
    if (queued.length === 0) return
    setCollection((current) =>
      reduceWorkspaceAgentSessionEvents(current, queued)
    )
  }, [setCollection])

  const startConversation = useCallback(async () => {
    if (isCreatingRef.current || isDisposedRef.current) return
    isCreatingRef.current = true
    const creation = creationRef.current + 1
    creationRef.current = creation
    const nextDocumentContext =
      documentContext &&
      createWorkspacePathKey(documentContext.workspaceRootPath) ===
      createWorkspacePathKey(workspaceRootPath)
        ? documentContext
        : null
    setStartError(null)
    setIsStarting(true)
    try {
      const descriptor = await api.create({ workspaceRootPath })
      if (isDisposedRef.current || creationRef.current !== creation) {
        void api.close({ sessionId: descriptor.id }).catch(() => undefined)
        return
      }
      nextSessionOrdinalRef.current += 1
      setCollection((current) =>
        addWorkspaceAgentSession(
          current,
          createWorkspaceAgentConversationState(
            descriptor,
            nextDocumentContext,
            nextSessionOrdinalRef.current
          )
        )
      )
    } catch (error) {
      if (!isDisposedRef.current && creationRef.current === creation) {
        setStartError(t('agent.startFailed', { message: formatError(error) }))
      }
    } finally {
      if (!isDisposedRef.current && creationRef.current === creation) {
        isCreatingRef.current = false
        setIsStarting(false)
      }
    }
  }, [api, documentContext, setCollection, t, workspaceRootPath])

  const selectSession = useCallback((sessionId: string) => {
    setCollection((current) =>
      selectWorkspaceAgentSession(current, sessionId)
    )
  }, [setCollection])

  const closeSession = useCallback((sessionId: string) => {
    const session = collectionRef.current.sessions.find(
      (candidate) => candidate.descriptor.id === sessionId
    )
    if (!session) return
    setCollection((current) =>
      removeWorkspaceAgentSession(current, sessionId)
    )
    void api.close({ sessionId }).catch(() => undefined)
  }, [api, setCollection])

  useEffect(() => {
    isDisposedRef.current = false
    return () => {
      isDisposedRef.current = true
      isCreatingRef.current = false
      didActivateRef.current = false
      creationRef.current += 1
      if (eventFrameRef.current !== null) {
        window.cancelAnimationFrame(eventFrameRef.current)
        eventFrameRef.current = null
      }
      eventQueueRef.current = []
      for (const session of collectionRef.current.sessions) {
        void api.close({ sessionId: session.descriptor.id })
          .catch(() => undefined)
      }
    }
  }, [api])

  useEffect(() => {
    if (!isActive || didActivateRef.current) return
    didActivateRef.current = true
    void startConversation()
  }, [isActive, startConversation])

  useEffect(() => {
    if (
      previousNewConversationRequestRef.current === newConversationRequest ||
      !didActivateRef.current
    ) {
      previousNewConversationRequestRef.current = newConversationRequest
      return
    }
    previousNewConversationRequestRef.current = newConversationRequest
    void startConversation()
  }, [newConversationRequest, startConversation])

  useEffect(() => api.onEvent((event) => {
    eventQueueRef.current.push(event)
    if (eventFrameRef.current === null) {
      eventFrameRef.current = window.requestAnimationFrame(flushEventQueue)
    }
  }), [api, flushEventQueue])

  const activeSession = useMemo(
    () => getActiveWorkspaceAgentSession(collection),
    [collection]
  )
  const activeStatus = activeSession?.view.status ??
    (isStarting && collection.sessions.length === 0 ? 'connecting' : null) ??
    (startError && collection.sessions.length === 0 ? 'error' : null)

  useEffect(() => {
    onStatusChange(activeStatus)
  }, [activeStatus, onStatusChange])

  return {
    sessions: collection.sessions,
    activeSession,
    activeSessionId: collection.activeSessionId,
    isStarting,
    startError,
    startConversation,
    selectSession,
    closeSession,
    updateSession
  }
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
