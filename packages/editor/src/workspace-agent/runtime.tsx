import IconPaperclip from '@tabler/icons-react/dist/esm/icons/IconPaperclip.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type {
  FormEvent,
  JSX,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode
} from 'react'

import { createWorkspacePathKey } from '@tylina/editor-host/workspace-path'
import type {
  WorkspaceAgentApi,
  WorkspaceAgentPromptAttachment,
  WorkspaceAgentSessionStatus
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceAgentSkillId,
  WorkspaceAgentSkillTarget
} from '@tylina/editor-host/workspace-agent-skills'
import { useI18n } from '../app/locale'
import type {
  WorkspaceHistoryCaptureContext,
  WorkspaceHistoryReviewTarget
} from '../history/open-request'
import {
  appendWorkspaceAgentPromptAttachment,
  isSameWorkspaceAgentAttachment,
  mergeWorkspaceAgentPromptAttachments,
  type WorkspaceAgentAttachmentCandidate
} from './attachments'
import type {
  WorkspaceAgentLinkNavigation,
  WorkspaceAgentLinkNavigationEntry
} from './link-navigation'
import { useWorkspaceAgentCatalog } from './agent-catalog'
import { WorkspaceAgentPicker } from './agent-picker'
import { WorkspaceAgentAttachmentPicker } from './attachment-picker'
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
  useWorkspaceAgentComposerAttachments
} from './composer-attachments'
import {
  WorkspaceAgentComposerFooter,
  type WorkspaceAgentFooterPopover
} from './composer-footer'
import { useWorkspaceAgentComposerHistory } from './composer-history'
import {
  useWorkspaceAgentContextMention,
  WorkspaceAgentContextMentionPicker
} from './context-mention'
import {
  useWorkspaceAgentContextRequest,
  type WorkspaceAgentContextRequest
} from './context-request'
import { useWorkspaceAgentConfigPreferences } from './config-preference-runtime'
import {
  reduceWorkspaceAgentView
} from './model'
import {
  resolveWorkspaceAgentDefaultId,
  usePreferredWorkspaceAgentId
} from './preference'
import {
  useWorkspaceAgentPromptSubmission
} from './prompt-submission'
import { useWorkspaceAgentSessions } from './session-controller'
import {
  WorkspaceAgentSessionRestorationNotice
} from './session-restoration'
import {
  WorkspaceAgentSkillPicker
} from './skill-picker'
import { getWorkspaceAgentSkill } from './skill-catalog'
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
  AgentTranscript
} from './transcript'
import { useWorkspaceAgentEditHistory } from './use-edit-history'
import { WorkspaceAgentWelcome } from './welcome'
import type {
  WorkspaceAgentAutomaticContext
} from './automatic-context'
import {
  useWorkspaceAgentAutomaticPromptContext
} from './use-automatic-context'
import { WorkspaceAgentComposerContexts } from './composer-contexts'
import { useWorkspaceAgentMessageFlushPolicy } from './use-message-flush-policy'

const SCROLL_FOLLOW_THRESHOLD = 56

export function WorkspaceAgentSurface({
  api,
  workspaceRootPath,
  automaticContext,
  workspaceAttachmentCandidates = [],
  linkNavigationEntries = [],
  documentContext,
  historyContext,
  onShowWorkspaceHistory,
  onLocateWorkspaceEntry,
  onOpenWorkspaceSource,
  onManageAgentConnections,
  isActive,
  isVisible,
  newConversationRequest,
  contextRequest,
  onStatusChange,
  headerActions
}: {
  api: WorkspaceAgentApi
  workspaceRootPath: string
  automaticContext?: WorkspaceAgentAutomaticContext | null
  workspaceAttachmentCandidates?: WorkspaceAgentAttachmentCandidate[]
  linkNavigationEntries?: WorkspaceAgentLinkNavigationEntry[]
  documentContext?: WorkspaceAgentDocumentContext | null
  historyContext?: WorkspaceHistoryCaptureContext
  onShowWorkspaceHistory?(target?: WorkspaceHistoryReviewTarget): void
  onLocateWorkspaceEntry?(path: string): void
  onOpenWorkspaceSource?(path: string): void
  onManageAgentConnections?(): void
  isActive: boolean
  isVisible: boolean
  newConversationRequest: number
  contextRequest?: WorkspaceAgentContextRequest | null
  onStatusChange(status: WorkspaceAgentSessionStatus | null): void
  headerActions?: ReactNode
}): JSX.Element {
  const { t } = useI18n()
  const messageFlush = useWorkspaceAgentMessageFlushPolicy(
    isActive && isVisible
  )
  const agentCatalog = useWorkspaceAgentCatalog({
    api,
    enabled: isActive
  })
  const preferredAgentId = usePreferredWorkspaceAgentId()
  const defaultAgentId = resolveWorkspaceAgentDefaultId(
    agentCatalog.catalog,
    preferredAgentId
  )
  const editHistory = useWorkspaceAgentEditHistory(historyContext)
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
    deleteConversation,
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
    messageFlushIntervalMs: messageFlush.messageFlushIntervalMs,
    onEvent: editHistory.handleEvent,
    onStatusChange
  })
  const [isAgentPickerOpen, setIsAgentPickerOpen] = useState(false)
  const offeredAgentPickerWorkspaceKeysRef = useRef(new Set<string>())
  const [isSkillPickerOpen, setIsSkillPickerOpen] = useState(false)
  const [activeFooterPopover, setActiveFooterPopover] =
    useState<WorkspaceAgentFooterPopover>(null)
  const previousNewConversationRequestRef = useRef(newConversationRequest)
  const transcriptRef = useRef<HTMLDivElement>(null)
  const transcriptSessionIdRef = useRef<string | null>(null)
  const activeSessionIdRef = useRef(activeSessionId)
  const transcriptScrollStateRef = useRef(new Map<string, {
    followLatest: boolean
    scrollTop: number
  }>())
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const descriptor = activeSession?.descriptor ?? null
  const linkNavigation = useMemo<WorkspaceAgentLinkNavigation | undefined>(
    () =>
      onLocateWorkspaceEntry && onOpenWorkspaceSource
        ? {
            workspaceRootPath,
            runtimeRootPath: descriptor?.cwd ?? null,
            entries: linkNavigationEntries,
            onLocateWorkspaceEntry,
            onOpenWorkspaceSource
          }
        : undefined,
    [
      descriptor?.cwd,
      linkNavigationEntries,
      onLocateWorkspaceEntry,
      onOpenWorkspaceSource,
      workspaceRootPath
    ]
  )
  const view = activeSession?.view ?? null
  const prompt = activeSession?.prompt ?? ''
  const promptSkillId = activeSession?.promptSkillId ?? null
  const promptAttachments = activeSession?.promptAttachments ?? []
  const sessionDocumentContext = activeSession?.documentContext ?? null
  const dismissedDocumentContextEntryKeys =
    activeSession?.dismissedDocumentContextEntryKeys ?? []
  const localError = activeSession?.localError ?? null
  const lastPromptRequest = activeSession?.lastPromptRequest ?? null
  const lastPromptDocumentContextKey =
    activeSession?.lastPromptDocumentContextKey ?? null
  const canRetryLastPrompt = activeSession?.canRetryLastPrompt ?? false
  const pendingConfigOptionId =
    activeSession?.pendingConfigOptionId ?? null
  const isReconnecting = activeSession?.isReconnecting ?? false
  activeSessionIdRef.current = activeSessionId
  useEffect(() => setActiveFooterPopover(null), [activeSessionId])
  const composerPrompt = useWorkspaceAgentComposerHistory({
    sessionId: activeSessionId,
    prompt,
    inputRef: promptRef,
    updateSession
  })

  useEffect(() => {
    if (
      previousNewConversationRequestRef.current === newConversationRequest
    ) return
    previousNewConversationRequestRef.current = newConversationRequest
    setIsAgentPickerOpen(true)
  }, [newConversationRequest])

  useEffect(() => {
    if (
      !isActive ||
      !isVisible ||
      activeSession ||
      isStarting ||
      defaultAgentId ||
      agentCatalog.status === 'loading'
    ) return
    const workspaceKey = createWorkspacePathKey(workspaceRootPath)
    if (offeredAgentPickerWorkspaceKeysRef.current.has(workspaceKey)) return
    offeredAgentPickerWorkspaceKeysRef.current.add(workspaceKey)
    setIsAgentPickerOpen(true)
  }, [
    activeSession,
    agentCatalog.status,
    defaultAgentId,
    isActive,
    isStarting,
    isVisible,
    workspaceRootPath
  ])

  const updateActiveSession = useCallback((
    update: Parameters<typeof updateSession>[1]
  ): void => {
    if (activeSessionId) updateSession(activeSessionId, update)
  }, [activeSessionId, updateSession])
  const sessionWorkspaceRootPath =
    descriptor?.workspaceRootPath ?? workspaceRootPath
  const isSessionForCurrentWorkspace =
    createWorkspacePathKey(sessionWorkspaceRootPath) ===
    createWorkspacePathKey(workspaceRootPath)
  const automaticPromptContext = useWorkspaceAgentAutomaticPromptContext({
    activeSessionId,
    enabled: isSessionForCurrentWorkspace,
    context: automaticContext,
    state: activeSession?.automaticContextState,
    promptAttachments,
    updateActiveSession
  })
  const visiblePromptAttachments = automaticPromptContext.promptAttachments

  const setPrompt = composerPrompt.setPrompt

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
  const setPromptSkillId = useCallback((
    skillId: WorkspaceAgentSkillId | null
  ): void => {
    updateActiveSession((session) => ({
      ...session,
      promptSkillId: skillId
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
      visiblePromptAttachments
    ),
    [documentContextAttachments, visiblePromptAttachments]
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

  const focusPrompt = useCallback((): void => {
    window.requestAnimationFrame(() => promptRef.current?.focus())
  }, [])
  useWorkspaceAgentContextRequest({
    activeSessionId,
    contextRequest,
    sessionWorkspaceRootPath:
      descriptor?.workspaceRootPath ?? workspaceRootPath,
    appendPromptAttachment,
    updateActiveSession,
    setLocalError,
    focusPrompt
  })

  useEffect(() => {
    if (!activeSessionId) return
    setIsAgentPickerOpen(false)
    setIsSkillPickerOpen(false)
  }, [activeSessionId])
  useLayoutEffect(() => {
    if (activeSessionId) promptRef.current?.focus()
  }, [activeSessionId])

  useLayoutEffect(() => {
    const transcript = transcriptRef.current
    if (!isVisible || !isActive || !transcript || !activeSessionId) return
    if (transcript.querySelector('[data-agent-transcript-interaction-locked]')) return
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

  const setSessionConfigOption = useWorkspaceAgentConfigPreferences({
    api,
    activeSession,
    updateSession
  })

  const status = view?.status ?? descriptor?.status ??
    (!activeSession && isStarting ? 'connecting' : null)
  const canPrompt = status === 'ready'
  const canCompose =
    status === 'ready' ||
    status === 'running' ||
    status === 'cancelling' ||
    view?.disconnected === true
  const selectionAttachment = visiblePromptAttachments.find(
    (attachment) =>
      attachment.kind === 'selection' ||
      attachment.kind === 'semantic-node'
  ) ?? null
  const insertionPointAttachment = visiblePromptAttachments.find(
    (attachment) => attachment.kind === 'insertion-point'
  ) ?? null
  const skillTarget: WorkspaceAgentSkillTarget = selectionAttachment
    ? 'selection'
    : insertionPointAttachment
      ? 'insertion'
    : sessionDocumentContext?.documentState === 'blank'
      ? 'blank'
      : 'document'
  const composerAttachment = useWorkspaceAgentComposerAttachments({
    sessionId: activeSessionId,
    canCompose,
    sessionWorkspaceRootPath,
    isSessionForCurrentWorkspace,
    candidates: workspaceAttachmentCandidates,
    attachments: composerAttachments,
    inputRef: promptRef,
    appendAttachment: appendPromptAttachment,
    setLocalError
  })
  const handlePromptSubmitStarted = useCallback((sessionId: string): void => {
    automaticPromptContext.dismiss()
    composerAttachment.closePicker()
    setIsSkillPickerOpen(false)
    setActiveFooterPopover(null)
    transcriptScrollStateRef.current.set(sessionId, {
      followLatest: true,
      scrollTop: transcriptRef.current?.scrollTop ?? 0
    })
  }, [
    automaticPromptContext.dismiss,
    composerAttachment.closePicker
  ])
  const restorePromptFocus = useCallback((sessionId: string): void => {
    if (activeSessionIdRef.current !== sessionId) return
    window.requestAnimationFrame(() => promptRef.current?.focus())
  }, [])
  const { submitPrompt, retryLastPrompt } =
    useWorkspaceAgentPromptSubmission({
    api,
    sessionId: activeSessionId,
    status,
    prompt,
    promptSkillId,
    skillTarget,
    promptAttachments: visiblePromptAttachments,
    documentContextAttachments,
    submittedDocumentContextKey:
      activeSession?.submittedDocumentContextKey ?? null,
    lastPromptRequest,
    lastPromptDocumentContextKey,
    canRetryLastPrompt,
    updateSession,
    onSubmitStarted: handlePromptSubmitStarted,
    onRestoreDraftFocus: restorePromptFocus
    })
  const commandPicker = useWorkspaceAgentCommandPicker({
    sessionId: activeSessionId,
    commands: view?.commands ?? [],
    prompt,
    disabled: !canCompose,
    inputRef: promptRef,
    setPrompt
  })
  useEffect(() => {
    if (!commandPicker.isOpen) return
    composerAttachment.closePicker()
    setIsSkillPickerOpen(false)
    setActiveFooterPopover(null)
  }, [commandPicker.isOpen, composerAttachment.closePicker])
  const isDocumentContextUpdateAvailable = Boolean(
    isSessionForCurrentWorkspace &&
    documentContext &&
    !areWorkspaceAgentDocumentContextsEquivalent(
      sessionDocumentContext,
      documentContext
    )
  )
  const singleSelectionAttachment =
    visiblePromptAttachments.length === 1 &&
    (
      visiblePromptAttachments[0]?.kind === 'selection' ||
      visiblePromptAttachments[0]?.kind === 'semantic-node'
    )
      ? visiblePromptAttachments[0]
      : null
  const singleInsertionPointAttachment =
    visiblePromptAttachments.length === 1 &&
    visiblePromptAttachments[0]?.kind === 'insertion-point'
      ? visiblePromptAttachments[0]
      : null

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
  const dismissDocumentContextEntry = useCallback((
    entry: Parameters<
      typeof createWorkspaceAgentDocumentContextEntryKey
    >[0]
  ): void => {
    const key = createWorkspaceAgentDocumentContextEntryKey(entry)
    updateActiveSession((session) => ({
      ...session,
      dismissedDocumentContextEntryKeys:
        session.dismissedDocumentContextEntryKeys.includes(key)
          ? session.dismissedDocumentContextEntryKeys
          : [...session.dismissedDocumentContextEntryKeys, key]
    }))
  }, [updateActiveSession])
  const restoreDocumentContext = useCallback((): void => {
    updateActiveSession((session) => ({
      ...session,
      dismissedDocumentContextEntryKeys: []
    }))
  }, [updateActiveSession])

  const closeAttachmentPickerForContextMention =
    useCallback(() => {
      composerAttachment.closePicker()
      setIsSkillPickerOpen(false)
      setActiveFooterPopover(null)
    }, [composerAttachment.closePicker])
  const contextMention = useWorkspaceAgentContextMention({
    sessionId: activeSessionId,
    prompt,
    candidates: workspaceAttachmentCandidates,
    attachments: composerAttachments,
    disabled: !canCompose || !isSessionForCurrentWorkspace,
    inputRef: promptRef,
    setPrompt,
    onAttach: composerAttachment.attachCandidate,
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
  const handleLoadSessionHistory = useCallback((
    sessionId: string,
    cursor?: string | null
  ): void => {
    void loadSessionHistory(sessionId, cursor)
  }, [loadSessionHistory])

  return (
    <div
      className="workspaceAgentSurface"
      data-active={isActive ? 'true' : 'false'}
      data-attachment-picker={composerAttachment.isPickerOpen
        ? 'true'
        : undefined}
      role="tabpanel"
      aria-hidden={!isActive}
      onFocusCapture={messageFlush.onFocusCapture}
      onBlurCapture={messageFlush.onBlurCapture}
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
          onLoadSessionHistory={handleLoadSessionHistory}
          onRestoreConversation={restoreConversation}
          onDeleteConversation={deleteConversation}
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
          onManageConnections={onManageAgentConnections
            ? () => {
                setIsAgentPickerOpen(false)
                onManageAgentConnections()
              }
            : undefined}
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
            disabled={!canCompose}
            onOpenSkills={() => {
              commandPicker.trackPrompt(prompt)
              composerAttachment.closePicker()
              setActiveFooterPopover(null)
              setIsSkillPickerOpen(true)
            }}
            onUsePrompt={(nextPrompt, skillId) => {
              setPrompt(nextPrompt)
              setPromptSkillId(skillId)
              window.requestAnimationFrame(() => promptRef.current?.focus())
            }}
          />
        ) : null}
        {view?.plan.length ? <AgentPlan entries={view.plan} /> : null}
        {view ? (
          <AgentTranscript
            agentId={descriptor?.agentId ?? ''}
            sessionId={descriptor?.agentSessionId ?? descriptor?.id ?? ''}
            items={view.transcript}
            status={status}
            renderingActive={isActive && isVisible}
            historyReviewTargets={editHistory.reviewTargets}
            linkNavigation={linkNavigation}
            onRespondPermission={respondPermission}
            onShowWorkspaceHistory={onShowWorkspaceHistory}
          />
        ) : null}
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
          <WorkspaceAgentError
            message={view.error}
            retryLabel={t('agent.resendLastPrompt')}
            onRetry={canRetryLastPrompt
              ? () => void retryLastPrompt()
              : undefined}
          />
        ) : null}
        {localError ? (
          <WorkspaceAgentError
            message={localError}
            retryLabel={t('agent.resendLastPrompt')}
            onRetry={canRetryLastPrompt
              ? () => void retryLastPrompt()
              : undefined}
          />
        ) : null}
        {startError ? <WorkspaceAgentError message={startError} /> : null}
        {agentCatalog.status === 'error' ? (
          <WorkspaceAgentError
            message={t('agent.agentDiscoveryFailed', {
              message: agentCatalog.error ?? ''
            })}
          />
        ) : null}
        <div className="workspaceAgentTranscriptAnchor" aria-hidden="true" />
      </div>

      {composerAttachment.isPickerOpen ? (
        <WorkspaceAgentAttachmentPicker
          candidates={composerAttachment.candidates}
          attachments={composerAttachment.attachments}
          onAttach={composerAttachment.attachCandidate}
          onRequestClose={composerAttachment.closePicker}
        />
      ) : null}

      <form
        className="workspaceAgentComposer"
        data-drop-active={composerAttachment.isDropActive ? 'true' : undefined}
        onDragEnter={composerAttachment.handleDragEnter}
        onDragOver={composerAttachment.handleDragOver}
        onDragLeave={composerAttachment.handleDragLeave}
        onDrop={composerAttachment.handleDrop}
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void submitPrompt()
        }}
      >
        {isSkillPickerOpen ? (
          <WorkspaceAgentSkillPicker
            target={skillTarget}
            selectedSkillId={promptSkillId}
            onSelect={(skillId) => {
              setPromptSkillId(skillId)
              if (prompt.trim().length === 0) {
                setPrompt(t(getWorkspaceAgentSkill(skillId).promptKey))
              }
              setIsSkillPickerOpen(false)
              window.requestAnimationFrame(() => promptRef.current?.focus())
            }}
            onRequestClose={(restorePromptFocus) => {
              setIsSkillPickerOpen(false)
              if (restorePromptFocus) {
                window.requestAnimationFrame(() => promptRef.current?.focus())
              }
            }}
          />
        ) : null}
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
        {composerAttachment.isDropActive ? (
          <div className="workspaceAgentComposerDropHint" role="status">
            <IconPaperclip size={15} stroke={1.7} aria-hidden="true" />
            <span>{t('agent.attachmentDropHint')}</span>
          </div>
        ) : null}
        <WorkspaceAgentComposerContexts
          promptSkillId={promptSkillId}
          skillTarget={skillTarget}
          documentContext={sessionDocumentContext}
          dismissedDocumentContextEntryKeys={
            dismissedDocumentContextEntryKeySet
          }
          documentContextUpdateAvailable={isDocumentContextUpdateAvailable}
          promptAttachments={visiblePromptAttachments}
          disabled={!canCompose}
          onRemoveSkill={() => setPromptSkillId(null)}
          onDismissDocumentContextEntry={dismissDocumentContextEntry}
          onRestoreDocumentContext={restoreDocumentContext}
          onUpdateDocumentContext={updateDocumentContext}
          onRemoveAttachment={automaticPromptContext.remove}
        />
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
                : singleInsertionPointAttachment
                  ? t('agent.insertionPromptPlaceholder')
                : t('agent.promptPlaceholder')}
          onChange={(event) => {
            const next = composerPrompt.applyInputEvent(event)
            contextMention.trackSelection(
              next.value,
              next.selectionStart,
              next.selectionEnd
            )
            commandPicker.trackPrompt(next.value)
          }}
          onSelect={(event) => {
            const selectionStart = event.currentTarget.selectionStart
            const selectionEnd = event.currentTarget.selectionEnd
            composerPrompt.trackSelection(selectionStart, selectionEnd)
            contextMention.trackSelection(
              event.currentTarget.value,
              selectionStart,
              selectionEnd
            )
          }}
          onKeyDown={(event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
            if (composerPrompt.handleHistoryKeyDown(event)) return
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
        <div className="workspaceAgentComposerToolbar">
          <div className="workspaceAgentComposerLeading">
            <button
              type="button"
              className="workspaceAgentSkillTrigger"
              data-agent-skill-trigger
              aria-expanded={isSkillPickerOpen}
              aria-label={t('agent.openSkills')}
              title={t('agent.openSkills')}
              disabled={!canCompose}
              onClick={() => {
                commandPicker.trackPrompt(prompt)
                composerAttachment.closePicker()
                setActiveFooterPopover(null)
                setIsSkillPickerOpen((current) => !current)
              }}
            >
              <IconSparkles size={14} stroke={1.7} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="workspaceAgentAttach"
              data-agent-attachment-picker-trigger
              aria-expanded={composerAttachment.isPickerOpen}
              aria-label={t('agent.attachWorkspaceItem')}
              title={t('agent.attachWorkspaceItem')}
              disabled={!canCompose || !isSessionForCurrentWorkspace}
              onClick={() => {
                setIsSkillPickerOpen(false)
                setActiveFooterPopover(null)
                composerAttachment.togglePicker()
              }}
            >
              <IconPaperclip size={14} stroke={1.7} aria-hidden="true" />
            </button>
          </div>
          <WorkspaceAgentComposerFooter
            sessionId={descriptor?.id ?? null}
            agentName={descriptor?.agentName ?? null}
            usage={view?.usage ?? null}
            configOptions={view?.configOptions ?? []}
            pendingConfigOptionId={pendingConfigOptionId}
            status={status}
            canCompose={canCompose}
            canPrompt={canPrompt}
            hasPrompt={prompt.trim().length > 0}
            activePopover={activeFooterPopover}
            onActivePopoverChange={setActiveFooterPopover}
            onOpenPopover={() => {
              composerAttachment.closePicker()
              setIsSkillPickerOpen(false)
            }}
            onConfigChange={(configId, value) => {
              void setSessionConfigOption(configId, value)
            }}
            onCancel={() => void cancel()}
          />
        </div>
      </form>
    </div>
  )
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
