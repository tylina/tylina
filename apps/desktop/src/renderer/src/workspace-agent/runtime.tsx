import {
  IconPaperclip,
  IconPlayerStop,
  IconSend2
} from '@tabler/icons-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type {
  DragEvent as ReactDragEvent,
  FormEvent,
  JSX,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode
} from 'react'

import { createWorkspacePathKey } from '../../../shared/workspace-path'
import type {
  WorkspaceAgentApi,
  WorkspaceAgentPromptAttachment,
  WorkspaceAgentSelectionAttachment,
  WorkspaceAgentSessionStatus
} from '../../../shared/workspace-agent'
import { useI18n } from '../app/locale'
import {
  TYLINA_WORKSPACE_ENTRY_DRAG_TYPE
} from '../workspace/file-tree-model'
import {
  appendWorkspaceAgentPromptAttachment,
  isWorkspaceAgentAttachmentDrag,
  isSameWorkspaceAgentAttachment,
  mergeWorkspaceAgentPromptAttachments,
  resolveWorkspaceAgentAttachmentDrop,
  type WorkspaceAgentAttachmentCandidate
} from './attachments'
import { useWorkspaceAgentCatalog } from './agent-catalog'
import { WorkspaceAgentPicker } from './agent-picker'
import { WorkspaceAgentAttachmentPicker } from './attachment-picker'
import {
  AgentComposerAttachment,
  createAttachmentKey,
  formatSelectionLocation
} from './attachment-ui'
import { WorkspaceAgentDocumentContextPanel } from './document-context'
import {
  areWorkspaceAgentDocumentContextsEquivalent,
  createWorkspaceAgentDocumentContextEntryKey,
  type WorkspaceAgentDocumentContext
} from './document-context-model'
import {
  useWorkspaceAgentCommandPicker,
  WorkspaceAgentCommandPicker
} from './command-picker'
import {
  useWorkspaceAgentContextMention,
  WorkspaceAgentContextMentionPicker
} from './context-mention'
import {
  reduceWorkspaceAgentView
} from './model'
import {
  resolveWorkspaceAgentDefaultId,
  usePreferredWorkspaceAgentId
} from './preference'
import { useWorkspaceAgentSessions } from './session-controller'
import { WorkspaceAgentSessionConfig } from './session-config'
import {
  WorkspaceAgentSessionRestorationNotice
} from './session-restoration'
import { WorkspaceAgentUsageIndicator } from './usage'
import {
  WorkspaceAgentAuthentication,
  WorkspaceAgentDisconnected,
  WorkspaceAgentError,
  WorkspaceAgentLoading
} from './status-ui'
import {
  WorkspaceAgentNoConversation,
  WorkspaceAgentSessionSwitcher
} from './session-switcher'
import {
  AgentPlan,
  AgentTranscriptItem
} from './transcript'
import { WorkspaceAgentWelcome } from './welcome'

const SCROLL_FOLLOW_THRESHOLD = 56

export interface WorkspaceAgentContextRequest {
  id: number
  workspaceRootPath: string
  attachment: WorkspaceAgentSelectionAttachment
}

export function WorkspaceAgentSurface({
  api,
  workspaceRootPath,
  workspaceAttachmentCandidates = [],
  documentContext,
  isActive,
  isVisible,
  newConversationRequest,
  contextRequest,
  onStatusChange,
  headerActions
}: {
  api: WorkspaceAgentApi
  workspaceRootPath: string
  workspaceAttachmentCandidates?: WorkspaceAgentAttachmentCandidate[]
  documentContext?: WorkspaceAgentDocumentContext | null
  isActive: boolean
  isVisible: boolean
  newConversationRequest: number
  contextRequest?: WorkspaceAgentContextRequest | null
  onStatusChange(status: WorkspaceAgentSessionStatus | null): void
  headerActions?: ReactNode
}): JSX.Element {
  const { t } = useI18n()
  const agentCatalog = useWorkspaceAgentCatalog({
    api,
    enabled: isActive
  })
  const preferredAgentId = usePreferredWorkspaceAgentId()
  const defaultAgentId = resolveWorkspaceAgentDefaultId(
    agentCatalog.catalog,
    preferredAgentId
  )
  const {
    sessions,
    activeSession,
    activeSessionId,
    isStarting,
    isRestoring,
    startError,
    sessionHistory,
    startConversation,
    loadSessionHistory,
    restoreConversation,
    reconnectConversation,
    selectSession,
    closeSession,
    updateSession
  } = useWorkspaceAgentSessions({
    api,
    workspaceRootPath,
    documentContext,
    defaultAgentId,
    isActive,
    onStatusChange
  })
  const [isAgentPickerOpen, setIsAgentPickerOpen] = useState(false)
  const [isAttachmentDropActive, setIsAttachmentDropActive] = useState(false)
  const [isAttachmentPickerOpen, setIsAttachmentPickerOpen] = useState(false)
  const previousContextRequestRef = useRef(0)
  const previousNewConversationRequestRef = useRef(newConversationRequest)
  const transcriptRef = useRef<HTMLDivElement>(null)
  const transcriptSessionIdRef = useRef<string | null>(null)
  const activeSessionIdRef = useRef(activeSessionId)
  const transcriptScrollStateRef = useRef(new Map<string, {
    followLatest: boolean
    scrollTop: number
  }>())
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const attachmentDragDepthRef = useRef(0)
  const descriptor = activeSession?.descriptor ?? null
  const view = activeSession?.view ?? null
  const prompt = activeSession?.prompt ?? ''
  const promptAttachments = activeSession?.promptAttachments ?? []
  const sessionDocumentContext = activeSession?.documentContext ?? null
  const dismissedDocumentContextEntryKeys =
    activeSession?.dismissedDocumentContextEntryKeys ?? []
  const localError = activeSession?.localError ?? null
  const pendingConfigOptionId =
    activeSession?.pendingConfigOptionId ?? null
  const isReconnecting = activeSession?.isReconnecting ?? false
  activeSessionIdRef.current = activeSessionId

  useEffect(() => {
    if (
      previousNewConversationRequestRef.current === newConversationRequest
    ) return
    previousNewConversationRequestRef.current = newConversationRequest
    setIsAgentPickerOpen(true)
  }, [newConversationRequest])

  const updateActiveSession = useCallback((
    update: Parameters<typeof updateSession>[1]
  ): void => {
    if (activeSessionId) updateSession(activeSessionId, update)
  }, [activeSessionId, updateSession])

  const setPrompt = useCallback((
    nextPrompt: string | ((current: string) => string)
  ): void => {
    updateActiveSession((session) => ({
      ...session,
      prompt: typeof nextPrompt === 'function'
        ? nextPrompt(session.prompt)
        : nextPrompt
    }))
  }, [updateActiveSession])

  const setPromptAttachments = useCallback((
    nextAttachments:
      WorkspaceAgentPromptAttachment[] |
      ((current: WorkspaceAgentPromptAttachment[]) =>
        WorkspaceAgentPromptAttachment[])
  ): void => {
    updateActiveSession((session) => ({
      ...session,
      promptAttachments: typeof nextAttachments === 'function'
        ? nextAttachments(session.promptAttachments)
        : nextAttachments
    }))
  }, [updateActiveSession])

  const setLocalError = useCallback((error: string | null): void => {
    updateActiveSession((session) => ({ ...session, localError: error }))
  }, [updateActiveSession])
  const dismissedDocumentContextEntryKeySet = useMemo(
    () => new Set(dismissedDocumentContextEntryKeys),
    [dismissedDocumentContextEntryKeys]
  )
  const documentContextAttachments = useMemo(
    () => sessionDocumentContext?.entries
      .filter((entry) => !dismissedDocumentContextEntryKeySet.has(
        createWorkspaceAgentDocumentContextEntryKey(entry)
      ))
      .map((entry) => entry.attachment) ?? [],
    [dismissedDocumentContextEntryKeySet, sessionDocumentContext]
  )
  const composerAttachments = useMemo(
    () => mergeWorkspaceAgentPromptAttachments(
      documentContextAttachments,
      promptAttachments
    ),
    [documentContextAttachments, promptAttachments]
  )

  const appendPromptAttachment = useCallback((
    attachment: WorkspaceAgentPromptAttachment
  ): void => {
    setPromptAttachments((current) => {
      const combined = mergeWorkspaceAgentPromptAttachments(
        documentContextAttachments,
        current
      )
      const nextCombined = appendWorkspaceAgentPromptAttachment(
        combined,
        attachment
      )
      return nextCombined === combined
        ? current
        : appendWorkspaceAgentPromptAttachment(current, attachment)
    })
  }, [documentContextAttachments, setPromptAttachments])

  useEffect(() => {
    if (
      !activeSessionId ||
      !contextRequest ||
      contextRequest.id === previousContextRequestRef.current
    ) {
      return
    }
    previousContextRequestRef.current = contextRequest.id
    const sessionWorkspaceRootPath =
      descriptor?.workspaceRootPath ?? workspaceRootPath
    if (
      createWorkspacePathKey(contextRequest.workspaceRootPath) !==
      createWorkspacePathKey(sessionWorkspaceRootPath)
    ) {
      setLocalError(t('agent.attachmentWrongWorkspace'))
      return
    }
    appendPromptAttachment(contextRequest.attachment)
    setLocalError(null)
    window.requestAnimationFrame(() => promptRef.current?.focus())
  }, [
    activeSessionId,
    appendPromptAttachment,
    contextRequest,
    descriptor?.workspaceRootPath,
    t,
    workspaceRootPath
  ])

  useEffect(() => {
    setIsAttachmentPickerOpen(false)
    setIsAgentPickerOpen(false)
    attachmentDragDepthRef.current = 0
    setIsAttachmentDropActive(false)
    if (activeSessionId) {
      window.requestAnimationFrame(() => promptRef.current?.focus())
    }
  }, [activeSessionId])

  useLayoutEffect(() => {
    const transcript = transcriptRef.current
    if (!isVisible || !isActive || !transcript || !activeSessionId) return
    const scrollState = transcriptScrollStateRef.current.get(activeSessionId) ?? {
      followLatest: true,
      scrollTop: 0
    }
    if (transcriptSessionIdRef.current !== activeSessionId) {
      transcriptSessionIdRef.current = activeSessionId
      transcript.scrollTop = scrollState.followLatest
        ? transcript.scrollHeight
        : scrollState.scrollTop
      return
    }
    if (scrollState.followLatest) transcript.scrollTop = transcript.scrollHeight
  }, [activeSessionId, isActive, isVisible, view?.lastSequence])

  useLayoutEffect(() => {
    const textarea = promptRef.current
    if (!textarea || !isActive || !isVisible) return
    textarea.style.height = '0px'
    textarea.style.height = `${Math.min(144, Math.max(38, textarea.scrollHeight))}px`
  }, [isActive, isVisible, prompt])

  const submitPrompt = useCallback(async () => {
    const sessionId = activeSessionId
    const text = prompt.trim()
    if (!sessionId || !text || view?.status !== 'ready') return
    const oneShotAttachments = promptAttachments
    const attachments = mergeWorkspaceAgentPromptAttachments(
      documentContextAttachments,
      oneShotAttachments
    )
    updateSession(sessionId, (session) => ({
      ...session,
      prompt: '',
      promptAttachments: [],
      localError: null
    }))
    setIsAttachmentPickerOpen(false)
    transcriptScrollStateRef.current.set(sessionId, {
      followLatest: true,
      scrollTop: transcriptRef.current?.scrollTop ?? 0
    })
    try {
      await api.prompt(attachments.length > 0
        ? { sessionId, prompt: text, attachments }
        : { sessionId, prompt: text })
    } catch (error) {
      updateSession(sessionId, (session) => ({
        ...session,
        prompt: session.prompt.length > 0 ? session.prompt : text,
        promptAttachments: mergeWorkspaceAgentPromptAttachments(
          oneShotAttachments,
          session.promptAttachments
        ),
        localError: t('agent.requestFailed', { message: formatError(error) })
      }))
      if (activeSessionIdRef.current === sessionId) {
        window.requestAnimationFrame(() => promptRef.current?.focus())
      }
    }
  }, [
    activeSessionId,
    api,
    documentContextAttachments,
    prompt,
    promptAttachments,
    t,
    updateSession,
    view?.status
  ])

  const authenticate = useCallback(async (methodId: string) => {
    const sessionId = activeSessionId
    if (!sessionId) return
    updateSession(sessionId, (session) => ({
      ...session,
      localError: null,
      view: { ...session.view, status: 'connecting' }
    }))
    try {
      await api.authenticate({ sessionId, methodId })
    } catch (error) {
      updateSession(sessionId, (session) => ({
        ...session,
        localError: t('agent.requestFailed', { message: formatError(error) })
      }))
    }
  }, [activeSessionId, api, t, updateSession])

  const cancel = useCallback(async () => {
    const sessionId = activeSessionId
    if (!sessionId) return
    try {
      await api.cancel({ sessionId })
    } catch (error) {
      updateSession(sessionId, (session) => ({
        ...session,
        localError: t('agent.requestFailed', { message: formatError(error) })
      }))
    }
  }, [activeSessionId, api, t, updateSession])

  const respondPermission = useCallback(async (
    requestId: string,
    optionId: string | null
  ) => {
    const sessionId = activeSessionId
    if (!sessionId) return
    updateSession(sessionId, (session) => ({
      ...session,
      view: reduceWorkspaceAgentView(session.view, {
          type: 'permission-resolved',
          requestId,
          optionId
      })
    }))
    try {
      await api.respondPermission({ sessionId, requestId, optionId })
    } catch (error) {
      updateSession(sessionId, (session) => ({
        ...session,
        localError: t('agent.requestFailed', { message: formatError(error) })
      }))
    }
  }, [activeSessionId, api, t, updateSession])

  const setSessionConfigOption = useCallback(async (
    configId: string,
    value: string | boolean
  ) => {
    const sessionId = activeSessionId
    if (!sessionId) return
    updateSession(sessionId, (session) => ({
      ...session,
      pendingConfigOptionId: configId,
      localError: null
    }))
    try {
      await api.setConfigOption({ sessionId, configId, value })
    } catch (error) {
      updateSession(sessionId, (session) => ({
        ...session,
        pendingConfigOptionId: null,
        localError: t('agent.configUpdateFailed', {
          message: formatError(error)
        })
      }))
    }
  }, [activeSessionId, api, t, updateSession])

  const status = view?.status ?? descriptor?.status ??
    (!activeSession && isStarting ? 'connecting' : null)
  const canPrompt = status === 'ready'
  const canCompose =
    status === 'ready' ||
    status === 'running' ||
    status === 'cancelling' ||
    view?.disconnected === true
  const commandPicker = useWorkspaceAgentCommandPicker({
    sessionId: activeSessionId,
    commands: view?.commands ?? [],
    prompt,
    disabled: !canCompose,
    inputRef: promptRef,
    setPrompt,
    onOpen: () => setIsAttachmentPickerOpen(false)
  })
  useEffect(() => {
    if (commandPicker.isOpen) setIsAttachmentPickerOpen(false)
  }, [commandPicker.isOpen])
  const sessionWorkspaceRootPath =
    descriptor?.workspaceRootPath ?? workspaceRootPath
  const isSessionForCurrentWorkspace =
    createWorkspacePathKey(sessionWorkspaceRootPath) ===
    createWorkspacePathKey(workspaceRootPath)
  const isDocumentContextUpdateAvailable = Boolean(
    isSessionForCurrentWorkspace &&
    documentContext &&
    !areWorkspaceAgentDocumentContextsEquivalent(
      sessionDocumentContext,
      documentContext
    )
  )
  const singleSelectionAttachment =
    promptAttachments.length === 1 &&
    promptAttachments[0]?.kind === 'selection'
      ? promptAttachments[0]
      : null

  useEffect(() => {
    if (!isSessionForCurrentWorkspace) setIsAttachmentPickerOpen(false)
  }, [isSessionForCurrentWorkspace])

  const updateDocumentContext = useCallback(() => {
    if (
      !activeSessionId ||
      !documentContext ||
      !isSessionForCurrentWorkspace
    ) return
    updateSession(activeSessionId, (session) => ({
      ...session,
      documentContext,
      dismissedDocumentContextEntryKeys: [],
      promptAttachments: session.promptAttachments.filter((attachment) =>
        !documentContext.entries.some((entry) =>
          isSameWorkspaceAgentAttachment(entry.attachment, attachment)
        )
      )
    }))
  }, [
    activeSessionId,
    documentContext,
    isSessionForCurrentWorkspace,
    updateSession
  ])

  const resetAttachmentDrag = (): void => {
    attachmentDragDepthRef.current = 0
    setIsAttachmentDropActive(false)
  }

  const handleAttachmentDragEnter = (
    event: ReactDragEvent<HTMLFormElement>
  ): void => {
    if (!isWorkspaceAgentAttachmentDrag(event.dataTransfer.types)) return
    event.preventDefault()
    setIsAttachmentPickerOpen(false)
    attachmentDragDepthRef.current += 1
    setIsAttachmentDropActive(true)
  }

  const handleAttachmentDragOver = (
    event: ReactDragEvent<HTMLFormElement>
  ): void => {
    if (!isWorkspaceAgentAttachmentDrag(event.dataTransfer.types)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleAttachmentDragLeave = (): void => {
    if (attachmentDragDepthRef.current === 0) return
    attachmentDragDepthRef.current = Math.max(
      0,
      attachmentDragDepthRef.current - 1
    )
    if (attachmentDragDepthRef.current === 0) {
      setIsAttachmentDropActive(false)
    }
  }

  const handleAttachmentDrop = (
    event: ReactDragEvent<HTMLFormElement>
  ): void => {
    if (!isWorkspaceAgentAttachmentDrag(event.dataTransfer.types)) return
    event.preventDefault()
    event.stopPropagation()
    resetAttachmentDrag()
    const result = resolveWorkspaceAgentAttachmentDrop({
      data: event.dataTransfer.getData(TYLINA_WORKSPACE_ENTRY_DRAG_TYPE),
      workspaceRootPath: sessionWorkspaceRootPath
    })
    if (result.status !== 'resolved') {
      setLocalError(t(
        result.status === 'wrong-workspace'
          ? 'agent.attachmentWrongWorkspace'
          : 'agent.attachmentInvalid'
      ))
      return
    }
    appendPromptAttachment(result.attachment)
    setLocalError(null)
    window.requestAnimationFrame(() => promptRef.current?.focus())
  }

  const closeAttachmentPicker = useCallback((
    restorePromptFocus: boolean
  ): void => {
    setIsAttachmentPickerOpen(false)
    if (restorePromptFocus) {
      window.requestAnimationFrame(() => promptRef.current?.focus())
    }
  }, [])

  const attachWorkspaceCandidate = useCallback((
    candidate: WorkspaceAgentAttachmentCandidate
  ): void => {
    if (!isSessionForCurrentWorkspace) {
      setLocalError(t('agent.attachmentWrongWorkspace'))
      return
    }
    appendPromptAttachment({
      kind: 'workspace-entry',
      path: candidate.path,
      entryKind: candidate.entryKind
    })
    setLocalError(null)
  }, [appendPromptAttachment, isSessionForCurrentWorkspace, t])
  const closeAttachmentPickerForContextMention =
    useCallback(() => setIsAttachmentPickerOpen(false), [])
  const contextMention = useWorkspaceAgentContextMention({
    sessionId: activeSessionId,
    prompt,
    candidates: workspaceAttachmentCandidates,
    attachments: composerAttachments,
    disabled: !canCompose || !isSessionForCurrentWorkspace,
    inputRef: promptRef,
    setPrompt,
    onAttach: attachWorkspaceCandidate,
    onOpen: closeAttachmentPickerForContextMention
  })
  const activeComposerPicker = contextMention.isOpen
    ? contextMention
    : commandPicker.isOpen ? commandPicker : null
  const hasComposerSuggestions = Boolean(
    view?.commands.length || isSessionForCurrentWorkspace
  )
  const workingSessionCount = sessions.filter((session) =>
    session.view.status === 'running' ||
    session.view.status === 'cancelling'
  ).length
  const handleCloseSession = useCallback((sessionId: string): void => {
    transcriptScrollStateRef.current.delete(sessionId)
    closeSession(sessionId)
  }, [closeSession])

  return (
    <div
      className="workspaceAgentSurface"
      data-active={isActive ? 'true' : 'false'}
      data-attachment-picker={isAttachmentPickerOpen ? 'true' : undefined}
      role="tabpanel"
      aria-hidden={!isActive}
    >
      <header className="workspaceAgentHeader">
        <WorkspaceAgentSessionSwitcher
          sessions={sessions}
          activeSessionId={activeSessionId}
          isStarting={isStarting}
          isRestoring={isRestoring}
          sessionHistory={sessionHistory}
          onSelect={selectSession}
          onClose={handleCloseSession}
          onNewConversation={() => setIsAgentPickerOpen(true)}
          onLoadSessionHistory={(sessionId, cursor) => {
            void loadSessionHistory(sessionId, cursor)
          }}
          onRestoreConversation={restoreConversation}
        />
        <div className="workspaceAgentHeaderMeta">
          {isStarting ? (
            <span className="workspaceAgentHeaderStatus">
              <span aria-hidden="true" />
              {t('agent.startingConversation')}
            </span>
          ) : workingSessionCount > 0 ? (
            <span className="workspaceAgentHeaderStatus">
              <span aria-hidden="true" />
              {status === 'running' || status === 'cancelling'
                ? t('agent.working')
                : t('agent.backgroundWorking', {
                    count: workingSessionCount
                  })}
            </span>
          ) : null}
          {headerActions}
        </div>
      </header>

      {isAgentPickerOpen ? (
        <WorkspaceAgentPicker
          state={agentCatalog}
          defaultAgentId={defaultAgentId}
          isStarting={isStarting}
          onRefresh={agentCatalog.refresh}
          onSelect={(agentId) => {
            setIsAgentPickerOpen(false)
            void startConversation(agentId)
          }}
          onClose={() => setIsAgentPickerOpen(false)}
        />
      ) : null}

      <div
        ref={transcriptRef}
        className="workspaceAgentTranscript"
        onScroll={(event) => {
          const element = event.currentTarget
          if (!activeSessionId) return
          transcriptScrollStateRef.current.set(activeSessionId, {
            followLatest:
              element.scrollHeight - element.scrollTop - element.clientHeight <=
              SCROLL_FOLLOW_THRESHOLD,
            scrollTop: element.scrollTop
          })
        }}
      >
        {(isStarting || agentCatalog.status === 'loading') && !view ? (
          <WorkspaceAgentLoading
            label={isStarting
              ? t('agent.connecting')
              : t('agent.discoveringAgents')}
          />
        ) : null}
        {!view && !isStarting && agentCatalog.status !== 'loading' ? (
          <WorkspaceAgentNoConversation
            disabled={isStarting}
            onStart={() => setIsAgentPickerOpen(true)}
          />
        ) : null}
        {status === 'auth-required' && descriptor ? (
          <WorkspaceAgentAuthentication
            descriptor={descriptor}
            onAuthenticate={(methodId) => void authenticate(methodId)}
          />
        ) : null}
        <WorkspaceAgentSessionRestorationNotice
          restoration={view?.restoration ?? null}
        />
        {view && view.transcript.length === 0 &&
        (status === 'ready' || status === 'running' || status === 'cancelling') ? (
          <WorkspaceAgentWelcome
            selectionLocation={singleSelectionAttachment
              ? formatSelectionLocation(singleSelectionAttachment, t)
              : null}
            attachmentCount={promptAttachments.length}
            documentState={sessionDocumentContext?.documentState ?? 'unknown'}
            disabled={!canCompose}
            onUsePrompt={(nextPrompt) => {
              setPrompt(nextPrompt)
              window.requestAnimationFrame(() => promptRef.current?.focus())
            }}
          />
        ) : null}
        {view?.plan.length ? <AgentPlan entries={view.plan} /> : null}
        {view?.transcript.map((item) => (
          <AgentTranscriptItem
            key={item.id}
            item={item}
            onRespondPermission={respondPermission}
          />
        ))}
        {status === 'running' ? (
          <div className="workspaceAgentWorking" aria-label={t('agent.working')}>
            <span /><span /><span />
          </div>
        ) : null}
        {isReconnecting ? (
          <WorkspaceAgentLoading label={t('agent.reconnecting')} />
        ) : null}
        {view?.disconnected ? (
          <WorkspaceAgentDisconnected
            message={view.error ?? t('agent.disconnectedUnknown')}
            reconnectable={view.reconnectable}
            disabled={isStarting}
            onReconnect={() => {
              if (descriptor) void reconnectConversation(descriptor.id)
            }}
            onNewConversation={() => {
              if (descriptor) void startConversation(descriptor.agentId)
            }}
          />
        ) : view?.error ? (
          <WorkspaceAgentError message={view.error} />
        ) : null}
        {localError ? <WorkspaceAgentError message={localError} /> : null}
        {startError ? <WorkspaceAgentError message={startError} /> : null}
        {agentCatalog.status === 'error' ? (
          <WorkspaceAgentError
            message={t('agent.agentDiscoveryFailed', {
              message: agentCatalog.error ?? ''
            })}
          />
        ) : null}
      </div>

      {isAttachmentPickerOpen ? (
        <WorkspaceAgentAttachmentPicker
          candidates={workspaceAttachmentCandidates}
          attachments={composerAttachments}
          onAttach={attachWorkspaceCandidate}
          onRequestClose={closeAttachmentPicker}
        />
      ) : null}

      <form
        className="workspaceAgentComposer"
        data-drop-active={isAttachmentDropActive ? 'true' : undefined}
        onDragEnter={handleAttachmentDragEnter}
        onDragOver={handleAttachmentDragOver}
        onDragLeave={handleAttachmentDragLeave}
        onDrop={handleAttachmentDrop}
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void submitPrompt()
        }}
      >
        {contextMention.isOpen ? (
          <WorkspaceAgentContextMentionPicker
            results={contextMention.results}
            query={contextMention.query}
            activeIndex={contextMention.activeIndex}
            attachedKeys={contextMention.attachedKeys}
            onActiveIndexChange={contextMention.setActiveIndex}
            onSelect={contextMention.selectCandidate}
          />
        ) : null}
        {commandPicker.isOpen && descriptor ? (
          <WorkspaceAgentCommandPicker
            commands={commandPicker.filteredCommands}
            activeIndex={commandPicker.activeIndex}
            agentName={descriptor.agentName}
            onActiveIndexChange={commandPicker.setActiveIndex}
            onSelect={commandPicker.selectCommand}
          />
        ) : null}
        {isAttachmentDropActive ? (
          <div className="workspaceAgentComposerDropHint" role="status">
            <IconPaperclip size={15} stroke={1.7} aria-hidden="true" />
            <span>{t('agent.attachmentDropHint')}</span>
          </div>
        ) : null}
        {sessionDocumentContext || promptAttachments.length > 0 ? (
          <div className="workspaceAgentComposerContexts">
            {sessionDocumentContext ? (
              <WorkspaceAgentDocumentContextPanel
                context={sessionDocumentContext}
                dismissedEntryKeys={dismissedDocumentContextEntryKeySet}
                updateAvailable={isDocumentContextUpdateAvailable}
                disabled={!canCompose}
                onDismiss={(entry) => {
                  const key = createWorkspaceAgentDocumentContextEntryKey(entry)
                  updateActiveSession((session) => ({
                    ...session,
                    dismissedDocumentContextEntryKeys:
                      session.dismissedDocumentContextEntryKeys.includes(key)
                        ? session.dismissedDocumentContextEntryKeys
                        : [
                            ...session.dismissedDocumentContextEntryKeys,
                            key
                          ]
                  }))
                }}
                onRestore={() => updateActiveSession((session) => ({
                  ...session,
                  dismissedDocumentContextEntryKeys: []
                }))}
                onUpdate={updateDocumentContext}
              />
            ) : null}
            {promptAttachments.map((attachment, index) => (
              <AgentComposerAttachment
                key={createAttachmentKey(attachment)}
                attachment={attachment}
                onRemove={() => {
                  setPromptAttachments((current) =>
                    current.filter((_candidate, candidateIndex) =>
                      candidateIndex !== index
                    )
                  )
                }}
              />
            ))}
          </div>
        ) : null}
        <div className="workspaceAgentComposerLeading">
          {view?.commands.length ? (
            <button
              type="button"
              className="workspaceAgentCommandTrigger"
              data-agent-command-trigger
              aria-controls={commandPicker.pickerId}
              aria-expanded={commandPicker.isOpen}
              aria-label={t('agent.openCommands')}
              title={commandPicker.canOpen
                ? t('agent.openCommands')
                : t('agent.commandsRequireEmptyPrompt')}
              disabled={!commandPicker.canOpen}
              onClick={commandPicker.open}
            >
              <span aria-hidden="true">/</span>
            </button>
          ) : null}
          <button
            type="button"
            className="workspaceAgentAttach"
            data-agent-attachment-picker-trigger
            aria-expanded={isAttachmentPickerOpen}
            aria-label={t('agent.attachWorkspaceItem')}
            title={t('agent.attachWorkspaceItem')}
            disabled={!canCompose || !isSessionForCurrentWorkspace}
            onClick={() => setIsAttachmentPickerOpen((current) => !current)}
          >
            <IconPaperclip size={16} stroke={1.7} aria-hidden="true" />
          </button>
        </div>
        <textarea
          ref={promptRef}
          value={prompt}
          rows={1}
          disabled={!canCompose}
          role={hasComposerSuggestions ? 'combobox' : undefined}
          aria-autocomplete={hasComposerSuggestions ? 'list' : undefined}
          aria-haspopup={hasComposerSuggestions ? 'listbox' : undefined}
          aria-controls={activeComposerPicker?.pickerId}
          aria-expanded={Boolean(activeComposerPicker)}
          aria-activedescendant={activeComposerPicker?.activeOptionId}
          aria-label={t('agent.promptPlaceholder')}
          placeholder={status === 'auth-required'
            ? t('agent.authenticateFirst')
            : view?.disconnected
              ? t('agent.draftWhileDisconnected')
            : status === 'running' || status === 'cancelling'
              ? t('agent.draftWhileWorking')
              : singleSelectionAttachment
                ? t('agent.selectionPromptPlaceholder')
                : t('agent.promptPlaceholder')}
          onChange={(event) => {
            contextMention.trackSelection(
              event.currentTarget.value,
              event.currentTarget.selectionStart,
              event.currentTarget.selectionEnd
            )
            commandPicker.updatePrompt(event.currentTarget.value)
          }}
          onSelect={(event) => contextMention.trackSelection(
            event.currentTarget.value,
            event.currentTarget.selectionStart,
            event.currentTarget.selectionEnd
          )}
          onKeyDown={(event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
            if (contextMention.handlePromptKeyDown(event)) return
            if (commandPicker.handlePromptKeyDown(event)) return
            if (
              event.key !== 'Enter' ||
              event.shiftKey ||
              event.nativeEvent.isComposing ||
              !canPrompt
            ) return
            event.preventDefault()
            void submitPrompt()
          }}
        />
        {status === 'running' || status === 'cancelling' ? (
          <button
            type="button"
            className="workspaceAgentSend"
            data-mode="stop"
            disabled={status === 'cancelling'}
            aria-label={t('agent.stop')}
            title={t('agent.stop')}
            onClick={() => void cancel()}
          >
            <IconPlayerStop size={15} stroke={1.8} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="submit"
            className="workspaceAgentSend"
            disabled={!canPrompt || prompt.trim().length === 0}
            aria-label={t('agent.send')}
            title={t('agent.send')}
          >
            <IconSend2 size={16} stroke={1.8} aria-hidden="true" />
          </button>
        )}
        {view && descriptor &&
        (view.configOptions.length > 0 || view.usage) ? (
          <div className="workspaceAgentComposerFooter">
            <WorkspaceAgentSessionConfig
              key={descriptor.id}
              agentName={descriptor.agentName}
              options={view.configOptions}
              disabled={!canCompose}
              pendingOptionId={pendingConfigOptionId}
              onChange={(configId, value) => {
                void setSessionConfigOption(configId, value)
              }}
              onOpen={() => setIsAttachmentPickerOpen(false)}
            />
            <WorkspaceAgentUsageIndicator
              key={`usage:${descriptor.id}`}
              usage={view.usage}
              onOpen={() => setIsAttachmentPickerOpen(false)}
            />
          </div>
        ) : null}
      </form>
    </div>
  )
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
