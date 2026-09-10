import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'

import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import type {
  WorkspaceAgentApi,
  WorkspaceAgentEvent,
  WorkspaceAgentStoredSession,
  WorkspaceAgentSessionStatus
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import type {
  WorkspaceAgentDocumentContext
} from './document-context-model'
import {
  addWorkspaceAgentSession,
  createWorkspaceAgentConversationState,
  EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION,
  getWorkspaceAgentSessions,
  reduceWorkspaceAgentSessionEvents,
  removeWorkspaceAgentSession,
  selectWorkspaceAgentSession,
  updateWorkspaceAgentSession,
  type WorkspaceAgentConversationState,
  type WorkspaceAgentSessionCollection
} from './session-state'
import {
  resolveWorkspaceAgentEventPriority
} from './event-priority'

export interface WorkspaceAgentSessionController {
  sessions: WorkspaceAgentConversationState[]
  activeSession: WorkspaceAgentConversationState | null
  activeSessionId: string | null
  isStarting: boolean
  isRestoring: boolean
  hasCheckedSavedSessions: boolean
  startError: string | null
  sessionHistory: WorkspaceAgentSessionHistoryState
  savedHistorySourceId: string | null
  startConversation(agentId?: string, harnessId?: string): Promise<void>
  loadSessionHistory(sessionId: string, cursor?: string | null): Promise<void>
  restoreConversation(
    sourceSessionId: string,
    agentSessionId: string
  ): Promise<boolean>
  deleteConversation(
    sourceSessionId: string,
    agentSessionId: string
  ): Promise<boolean>
  reconnectConversation(sessionId: string): Promise<boolean>
  selectSession(sessionId: string): void
  closeSession(sessionId: string): void
  updateSession(
    sessionId: string,
    update: (
      session: WorkspaceAgentConversationState
    ) => WorkspaceAgentConversationState
  ): void
}

export interface WorkspaceAgentSessionHistoryState {
  sourceSessionId: string | null
  status: 'idle' | 'loading' | 'ready' | 'error'
  sessions: WorkspaceAgentStoredSession[]
  nextCursor: string | null
  canRestore: boolean
  restoresHistory: boolean
  canDelete: boolean
  error: string | null
}

const EMPTY_SESSION_HISTORY: WorkspaceAgentSessionHistoryState = {
  sourceSessionId: null,
  status: 'idle',
  sessions: [],
  nextCursor: null,
  canRestore: false,
  restoresHistory: false,
  canDelete: false,
  error: null
}

export function useWorkspaceAgentSessions({
  api,
  workspaceRootPath,
  documentContext,
  defaultAgentId,
  isActive,
  messageFlushIntervalMs,
  onEvent,
  onStatusChange
}: {
  api: WorkspaceAgentApi
  workspaceRootPath: string
  documentContext: WorkspaceAgentDocumentContext | null | undefined
  defaultAgentId: string | null
  isActive: boolean
  messageFlushIntervalMs: number
  onEvent?(
    event: WorkspaceAgentEvent,
    sessionWorkspaceRootPath: string | null,
    agentId: string | null,
    agentSessionId: string | null
  ): void
  onStatusChange(status: WorkspaceAgentSessionStatus | null): void
}): WorkspaceAgentSessionController {
  const { t } = useI18n()
  const [collection, setCollectionState] =
    useState<WorkspaceAgentSessionCollection>(
      EMPTY_WORKSPACE_AGENT_SESSION_COLLECTION
    )
  const [isStarting, setIsStarting] = useState(false)
  const [isRestoring, setIsRestoring] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const [sessionHistory, setSessionHistory] =
    useState<WorkspaceAgentSessionHistoryState>(EMPTY_SESSION_HISTORY)
  const collectionRef = useRef(collection)
  const isCreatingRef = useRef(false)
  const creationRef = useRef(0)
  const historyRequestRef = useRef(0)
  const nextSessionOrdinalRef = useRef(0)
  const isDisposedRef = useRef(false)
  const activatedWorkspaceKeysRef = useRef(new Set<string>())
  const restoredWorkspaceKeysRef = useRef(new Set<string>())
  const eventQueueRef = useRef<WorkspaceAgentEvent[]>([])
  const eventFrameRef = useRef<number | null>(null)
  const eventTimeoutRef = useRef<number | null>(null)
  const messageFlushIntervalRef = useRef(messageFlushIntervalMs)
  const onEventRef = useRef(onEvent)
  messageFlushIntervalRef.current = messageFlushIntervalMs
  onEventRef.current = onEvent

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
    const applyEvents = (): void => {
      setCollection((current) =>
        reduceWorkspaceAgentSessionEvents(current, queued)
      )
    }
    if (resolveWorkspaceAgentEventPriority(queued) === 'deferred') {
      startTransition(applyEvents)
    } else {
      applyEvents()
    }
  }, [setCollection])

  const scheduleEventFlush = useCallback((immediate: boolean): void => {
    if (immediate && eventTimeoutRef.current !== null) {
      window.clearTimeout(eventTimeoutRef.current)
      eventTimeoutRef.current = null
    }
    if (eventFrameRef.current !== null) return
    if (immediate) {
      eventFrameRef.current = window.requestAnimationFrame(flushEventQueue)
      return
    }
    if (eventTimeoutRef.current !== null) return
    eventTimeoutRef.current = window.setTimeout(() => {
      eventTimeoutRef.current = null
      if (eventFrameRef.current === null) {
        eventFrameRef.current = window.requestAnimationFrame(flushEventQueue)
      }
    }, messageFlushIntervalRef.current)
  }, [flushEventQueue])

  const startConversation = useCallback(async (agentId?: string, harnessId?: string) => {
    if (isCreatingRef.current || isDisposedRef.current) return
    const selectedAgentId = agentId ?? defaultAgentId
    if (!selectedAgentId) {
      setStartError(t('agent.catalogUnavailable'))
      return
    }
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
      const mainFileRelativePath =
        nextDocumentContext?.entries.find(
          (entry) => entry.roles.includes('main')
        )?.attachment.path
      const descriptor = await api.create({
        workspaceRootPath,
        agentId: selectedAgentId,
        ...(harnessId ? { harnessId } : {}),
        ...(mainFileRelativePath ? { mainFileRelativePath } : {})
      })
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
  }, [
    api,
    defaultAgentId,
    documentContext,
    setCollection,
    t,
    workspaceRootPath
  ])

  const loadSessionHistory = useCallback(async (
    sessionId: string,
    cursor: string | null = null
  ): Promise<void> => {
    if (isDisposedRef.current) return
    const request = historyRequestRef.current + 1
    historyRequestRef.current = request
    setSessionHistory((current) => ({
      sourceSessionId: sessionId,
      status: 'loading',
      sessions:
        cursor && current.sourceSessionId === sessionId
          ? current.sessions
          : [],
      nextCursor:
        cursor && current.sourceSessionId === sessionId
          ? current.nextCursor
          : null,
      canRestore:
        current.sourceSessionId === sessionId && current.canRestore,
      restoresHistory:
        current.sourceSessionId === sessionId && current.restoresHistory,
      canDelete:
        current.sourceSessionId === sessionId && current.canDelete,
      error: null
    }))
    try {
      const response = api.savedSessions
        ? await api.savedSessions.list({ workspaceRootPath, cursor })
        : await api.listSessions({ sessionId, ...(cursor ? { cursor } : {}) })
      if (isDisposedRef.current || historyRequestRef.current !== request) return
      setSessionHistory((current) => ({
        sourceSessionId: sessionId,
        status: 'ready',
        sessions: cursor && current.sourceSessionId === sessionId
          ? mergeStoredSessions(current.sessions, response.sessions)
          : response.sessions,
        nextCursor: response.nextCursor,
        canRestore: response.canRestore,
        restoresHistory: response.restoresHistory,
        canDelete: response.canDelete,
        error: null
      }))
    } catch (error) {
      if (isDisposedRef.current || historyRequestRef.current !== request) return
      setSessionHistory((current) => ({
        ...current,
        sourceSessionId: sessionId,
        status: 'error',
        error: t('agent.sessionHistoryFailed', {
          message: formatError(error)
        })
      }))
    }
  }, [api, t, workspaceRootPath])

  const restoreConversation = useCallback(async (
    sourceSessionId: string,
    agentSessionId: string
  ): Promise<boolean> => {
    if (isCreatingRef.current || isDisposedRef.current) return false
    isCreatingRef.current = true
    const creation = creationRef.current + 1
    creationRef.current = creation
    setIsRestoring(true)
    setSessionHistory((current) => ({ ...current, error: null }))
    try {
      const response = api.savedSessions
        ? await api.savedSessions.open({ workspaceRootPath, agentSessionId })
        : await api.restoreSession({ sourceSessionId, agentSessionId })
      if (isDisposedRef.current || creationRef.current !== creation) {
        if (response.status === 'restored') {
          void api.close({ sessionId: response.descriptor.id })
            .catch(() => undefined)
        }
        return false
      }
      if (response.status === 'already-open') {
        setCollection((current) =>
          selectWorkspaceAgentSession(current, response.sessionId)
        )
        return true
      }
      const nextDocumentContext =
        documentContext &&
        createWorkspacePathKey(documentContext.workspaceRootPath) ===
        createWorkspacePathKey(response.descriptor.workspaceRootPath)
          ? documentContext
          : null
      nextSessionOrdinalRef.current += 1
      setCollection((current) =>
        addWorkspaceAgentSession(
          current,
          createWorkspaceAgentConversationState(
            response.descriptor,
            nextDocumentContext,
            nextSessionOrdinalRef.current,
            response.replayEvents
          )
        )
      )
      setSessionHistory((current) => ({
        ...current,
        sessions: current.sessions.map((session) =>
          session.agentSessionId === agentSessionId
            ? { ...session, localSessionId: response.descriptor.id }
            : session
        )
      }))
      return true
    } catch (error) {
      if (!isDisposedRef.current && creationRef.current === creation) {
        setSessionHistory((current) => ({
          ...current,
          status: 'error',
          error: t('agent.sessionRestoreFailed', {
            message: formatError(error)
          })
        }))
      }
      return false
    } finally {
      if (!isDisposedRef.current && creationRef.current === creation) {
        isCreatingRef.current = false
        setIsRestoring(false)
      }
    }
  }, [api, documentContext, setCollection, t, workspaceRootPath])

  const deleteConversation = useCallback(async (
    sourceSessionId: string,
    agentSessionId: string
  ): Promise<boolean> => {
    if (isDisposedRef.current) return false
    setSessionHistory((current) => ({ ...current, error: null }))
    try {
      if (api.savedSessions) await api.savedSessions.remove({ workspaceRootPath, agentSessionId })
      else await api.deleteSession({ sourceSessionId, agentSessionId })
      if (isDisposedRef.current) return false
      setSessionHistory((current) => ({
        ...current,
        sessions: current.sessions.filter(
          (session) => session.agentSessionId !== agentSessionId
        )
      }))
      return true
    } catch (error) {
      if (!isDisposedRef.current) {
        setSessionHistory((current) => ({
          ...current,
          error: t('agent.sessionDeleteFailed', {
            message: formatError(error)
          })
        }))
      }
      return false
    }
  }, [api, t, workspaceRootPath])

  const reconnectConversation = useCallback(async (
    sessionId: string
  ): Promise<boolean> => {
    if (isDisposedRef.current) return false
    const current = collectionRef.current.sessions.find(
      (session) => session.descriptor.id === sessionId
    )
    if (!current?.view.disconnected || !current.view.reconnectable) return false
    updateSession(sessionId, (session) => ({
      ...session,
      localError: null,
      pendingConfigOptionId: null,
      isReconnecting: true,
      view: {
        ...session.view,
        status: 'connecting',
        error: null,
        stopReason: null,
        disconnected: false,
        reconnectable: false,
        configOptions: [],
        commands: [],
        usage: null,
        plan: []
      }
    }))
    try {
      const descriptor = await api.reconnect({ sessionId })
      if (isDisposedRef.current) return false
      updateSession(sessionId, (session) => ({
        ...session,
        descriptor,
        isReconnecting: false,
        view: {
          ...session.view,
          title: descriptor.title,
          cwd: descriptor.cwd,
          agentName: descriptor.agentName,
          status: descriptor.status,
          error: null,
          stopReason: null,
          disconnected: descriptor.disconnected,
          reconnectable: descriptor.reconnectable,
          configOptions: descriptor.configOptions,
          commands: descriptor.commands,
          usage: descriptor.usage
        }
      }))
      return descriptor.status === 'ready' ||
        descriptor.status === 'auth-required'
    } catch (error) {
      if (!isDisposedRef.current) {
        updateSession(sessionId, (session) => ({
          ...session,
          isReconnecting: false,
          view: {
            ...session.view,
            status: 'error',
            error: formatError(error),
            disconnected: true,
            reconnectable: session.descriptor.capabilities.resumeSession
          }
        }))
      }
      return false
    }
  }, [api, updateSession])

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
    if (api.savedSessions && collectionRef.current.activeSessionIdsByWorkspace[createWorkspacePathKey(session.descriptor.workspaceRootPath)] === sessionId) {
      void api.savedSessions.remember({ workspaceRootPath: session.descriptor.workspaceRootPath, agentSessionId: null })
        .catch((error) => setStartError(t('agent.sessionRestoreFailed', { message: formatError(error) })))
    }
    setCollection((current) =>
      removeWorkspaceAgentSession(current, sessionId)
    )
    setSessionHistory((current) => ({
      ...current,
      sessions: current.sessions.map((candidate) =>
        candidate.localSessionId === sessionId
          ? { ...candidate, localSessionId: null }
          : candidate
      )
    }))
    void api.close({ sessionId }).catch(() => undefined)
  }, [api, setCollection, t])

  useEffect(() => {
    isDisposedRef.current = false
    return () => {
      isDisposedRef.current = true
      isCreatingRef.current = false
      activatedWorkspaceKeysRef.current.clear()
      restoredWorkspaceKeysRef.current.clear()
      creationRef.current += 1
      historyRequestRef.current += 1
      if (eventFrameRef.current !== null) {
        window.cancelAnimationFrame(eventFrameRef.current)
        eventFrameRef.current = null
      }
      if (eventTimeoutRef.current !== null) {
        window.clearTimeout(eventTimeoutRef.current)
        eventTimeoutRef.current = null
      }
      eventQueueRef.current = []
      for (const session of collectionRef.current.sessions) {
        void api.close({ sessionId: session.descriptor.id })
          .catch(() => undefined)
      }
    }
  }, [api])

  useEffect(() => api.onEvent((event) => {
    const descriptor = collectionRef.current.sessions.find(
      (session) => session.descriptor.id === event.sessionId
    )?.descriptor
    onEventRef.current?.(
      event,
      descriptor?.workspaceRootPath ?? null,
      descriptor?.agentId ?? null,
      descriptor?.agentSessionId ?? null
    )
    eventQueueRef.current.push(event)
    scheduleEventFlush(event.type !== 'message-chunk')
  }), [api, scheduleEventFlush])

  useEffect(() => {
    if (
      eventTimeoutRef.current === null ||
      eventQueueRef.current.length === 0
    ) return
    window.clearTimeout(eventTimeoutRef.current)
    eventTimeoutRef.current = null
    scheduleEventFlush(false)
  }, [messageFlushIntervalMs, scheduleEventFlush])

  const workspaceProjection = useMemo(
    () => getWorkspaceAgentSessions(collection, workspaceRootPath),
    [collection, workspaceRootPath]
  )
  const {
    sessions: workspaceSessions,
    activeSession,
    activeSessionId
  } = workspaceProjection
  const workspaceKey = createWorkspacePathKey(workspaceRootPath)

  useEffect(() => {
    if (
      !isActive ||
      (!defaultAgentId && !api.savedSessions) ||
      isCreatingRef.current ||
      workspaceSessions.length > 0 ||
      activatedWorkspaceKeysRef.current.has(workspaceKey)
    ) {
      return
    }
    if (!api.savedSessions || restoredWorkspaceKeysRef.current.has(workspaceKey)) {
      if (defaultAgentId && !api.modelConnections) {
        activatedWorkspaceKeysRef.current.add(workspaceKey)
        void startConversation()
      }
      return
    }
    const creation = ++creationRef.current
    isCreatingRef.current = true
    setIsRestoring(true)
    void api.savedSessions.restoreLast({ workspaceRootPath }).then((response) => {
      if (isDisposedRef.current || creationRef.current !== creation) {
        if (response?.status === 'restored') void api.close({ sessionId: response.descriptor.id }).catch(() => undefined)
        return
      }
      restoredWorkspaceKeysRef.current.add(workspaceKey)
      if (response?.status === 'restored') {
        activatedWorkspaceKeysRef.current.add(workspaceKey)
        const context = documentContext && createWorkspacePathKey(documentContext.workspaceRootPath) === workspaceKey ? documentContext : null
        nextSessionOrdinalRef.current += 1
        setCollection((current) => addWorkspaceAgentSession(current, createWorkspaceAgentConversationState(
          response.descriptor, context, nextSessionOrdinalRef.current, response.replayEvents)))
      } else if (response?.status === 'already-open') {
        activatedWorkspaceKeysRef.current.add(workspaceKey)
        setCollection((current) => selectWorkspaceAgentSession(current, response.sessionId))
      }
    }).catch((error) => {
      if (!isDisposedRef.current && creationRef.current === creation) {
        activatedWorkspaceKeysRef.current.add(workspaceKey)
        setStartError(t('agent.sessionRestoreFailed', { message: formatError(error) }))
      }
    }).finally(() => {
      if (!isDisposedRef.current) {
        setIsRestoring(false)
        if (creationRef.current === creation) isCreatingRef.current = false
      }
    })
  }, [
    api,
    documentContext,
    setCollection,
    t,
    workspaceRootPath,
    defaultAgentId,
    isActive,
    isStarting,
    isRestoring,
    startConversation,
    workspaceKey,
    workspaceSessions.length
  ])

  useEffect(() => {
    if (!api.savedSessions || !activeSession?.descriptor.agentSessionId) return
    void api.savedSessions.remember({ workspaceRootPath, agentSessionId: activeSession.descriptor.agentSessionId })
      .catch((error) => setStartError(t('agent.sessionRestoreFailed', { message: formatError(error) })))
  }, [api, activeSession?.descriptor.agentSessionId, workspaceRootPath, t])

  const activeStatus = activeSession?.view.status ??
    (isStarting && workspaceSessions.length === 0 ? 'connecting' : null) ??
    (startError && workspaceSessions.length === 0 ? 'error' : null)

  useEffect(() => {
    onStatusChange(activeStatus)
  }, [activeStatus, onStatusChange])

  return {
    sessions: workspaceSessions,
    activeSession,
    activeSessionId,
    isStarting,
    isRestoring,
    startError,
    sessionHistory,
    hasCheckedSavedSessions: !api.savedSessions || restoredWorkspaceKeysRef.current.has(workspaceKey) || activatedWorkspaceKeysRef.current.has(workspaceKey),
    savedHistorySourceId: api.savedSessions ? workspaceRootPath : null,
    startConversation,
    loadSessionHistory,
    restoreConversation,
    deleteConversation,
    reconnectConversation,
    selectSession,
    closeSession,
    updateSession
  }
}

function mergeStoredSessions(
  current: WorkspaceAgentStoredSession[],
  additional: WorkspaceAgentStoredSession[]
): WorkspaceAgentStoredSession[] {
  const next = [...current]
  const indexes = new Map(
    next.map((session, index) => [session.agentSessionId, index])
  )
  for (const session of additional) {
    const index = indexes.get(session.agentSessionId)
    if (index === undefined) {
      indexes.set(session.agentSessionId, next.length)
      next.push(session)
    } else {
      next[index] = session
    }
  }
  return next
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
