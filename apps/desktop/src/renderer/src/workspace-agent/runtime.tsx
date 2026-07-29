import {
  IconPaperclip,
  IconPlayerStop,
  IconSend2,
  IconSparkles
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
  FormEvent,
  JSX,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode
} from 'react'

import { createWorkspacePathKey } from '../../../shared/workspace-path'
import type {
  WorkspaceAgentApi,
  WorkspaceAgentPromptAttachment,
  WorkspaceAgentSessionStatus
} from '../../../shared/workspace-agent'
import type {
  WorkspaceAgentSkillId,
  WorkspaceAgentSkillTarget
} from '../../../shared/workspace-agent-skills'
import { useI18n } from '../app/locale'
import {
  appendWorkspaceAgentPromptAttachment,
  isSameWorkspaceAgentAttachment,
  mergeWorkspaceAgentPromptAttachments,
  type WorkspaceAgentAttachmentCandidate
} from './attachments'
import { useWorkspaceAgentCatalog } from './agent-catalog'
import { WorkspaceAgentPicker } from './agent-picker'
import { WorkspaceAgentAttachmentPicker } from './attachment-picker'
import {
  AgentComposerAttachment,
  createAttachmentKey,
  formatInsertionLocation,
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
  useWorkspaceAgentComposerAttachments
} from './composer-attachments'
import {
  useWorkspaceAgentContextMention,
  WorkspaceAgentContextMentionPicker
} from './context-mention'
import {
  useWorkspaceAgentContextRequest,
  type WorkspaceAgentContextRequest
} from './context-request'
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
import { WorkspaceAgentSessionConfig } from './session-config'
import {
  WorkspaceAgentSessionRestorationNotice
} from './session-restoration'
import {
  SelectedWorkspaceAgentSkill,
  WorkspaceAgentSkillPicker
} from './skill-picker'
import { getWorkspaceAgentSkill } from './skill-catalog'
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

export function WorkspaceAgentSurface({
  api,
  workspaceRootPath,
  workspaceAttachmentCandidates = [],
  documentContext,
  onShowWorkspaceHistory,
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
  onShowWorkspaceHistory?: () => void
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
    onStatusChange
  })
  const [isAgentPickerOpen, setIsAgentPickerOpen] = useState(false)
  const [isSkillPickerOpen, setIsSkillPickerOpen] = useState(false)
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
  const view = activeSession?.view ?? null
  const prompt = activeSession?.prompt ?? ''
  const promptSkillId = activeSession?.promptSkillId ?? null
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
    setIsAgentPickerOpen(false)
    setIsSkillPickerOpen(false)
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
  const sessionWorkspaceRootPath =
    descriptor?.workspaceRootPath ?? workspaceRootPath
  const isSessionForCurrentWorkspace =
    createWorkspacePathKey(sessionWorkspaceRootPath) ===
    createWorkspacePathKey(workspaceRootPath)
  const selectionAttachment = promptAttachments.find(
    (attachment) => attachment.kind === 'selection'
  ) ?? null
  const insertionPointAttachment = promptAttachments.find(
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
    composerAttachment.closePicker()
    setIsSkillPickerOpen(false)
    transcriptScrollStateRef.current.set(sessionId, {
      followLatest: true,
      scrollTop: transcriptRef.current?.scrollTop ?? 0
    })
  }, [composerAttachment.closePicker])
  const restorePromptFocus = useCallback((sessionId: string): void => {
    if (activeSessionIdRef.current !== sessionId) return
    window.requestAnimationFrame(() => promptRef.current?.focus())
  }, [])
  const submitPrompt = useWorkspaceAgentPromptSubmission({
    api,
    sessionId: activeSessionId,
    status,
    prompt,
    promptSkillId,
    skillTarget,
    promptAttachments,
    documentContextAttachments,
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
    setPrompt,
    onOpen: () => {
      composerAttachment.closePicker()
      setIsSkillPickerOpen(false)
    }
  })
  useEffect(() => {
    if (!commandPicker.isOpen) return
    composerAttachment.closePicker()
    setIsSkillPickerOpen(false)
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
    promptAttachments.length === 1 &&
    promptAttachments[0]?.kind === 'selection'
      ? promptAttachments[0]
      : null
  const singleInsertionPointAttachment =
    promptAttachments.length === 1 &&
    promptAttachments[0]?.kind === 'insertion-point'
      ? promptAttachments[0]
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

  const closeAttachmentPickerForContextMention =
    useCallback(() => {
      composerAttachment.closePicker()
      setIsSkillPickerOpen(false)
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

  return (
    <div
      className="workspaceAgentSurface"
      data-active={isActive ? 'true' : 'false'}
      data-attachment-picker={composerAttachment.isPickerOpen
        ? 'true'
        : undefined}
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
            insertionLocation={singleInsertionPointAttachment
              ? formatInsertionLocation(singleInsertionPointAttachment, t)
              : null}
            attachmentCount={promptAttachments.length}
            documentState={sessionDocumentContext?.documentState ?? 'unknown'}
            disabled={!canCompose}
            onUsePrompt={(nextPrompt, skillId) => {
              setPrompt(nextPrompt)
              setPromptSkillId(skillId)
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
            onShowWorkspaceHistory={onShowWorkspaceHistory}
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
        {promptSkillId || sessionDocumentContext ||
        promptAttachments.length > 0 ? (
          <div className="workspaceAgentComposerContexts">
            {promptSkillId ? (
              <SelectedWorkspaceAgentSkill
                id={promptSkillId}
                target={skillTarget}
                onRemove={() => setPromptSkillId(null)}
              />
            ) : null}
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
                commandPicker.updatePrompt(prompt)
                composerAttachment.closePicker()
                setIsSkillPickerOpen((current) => !current)
              }}
            >
              <IconSparkles size={14} stroke={1.7} aria-hidden="true" />
            </button>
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
              aria-expanded={composerAttachment.isPickerOpen}
              aria-label={t('agent.attachWorkspaceItem')}
              title={t('agent.attachWorkspaceItem')}
              disabled={!canCompose || !isSessionForCurrentWorkspace}
              onClick={() => {
                setIsSkillPickerOpen(false)
                composerAttachment.togglePicker()
              }}
            >
              <IconPaperclip size={14} stroke={1.7} aria-hidden="true" />
            </button>
          </div>
          <div className="workspaceAgentComposerFooter">
            {view && descriptor ? (
              <>
                <WorkspaceAgentUsageIndicator
                  key={`usage:${descriptor.id}`}
                  usage={view.usage}
                  onOpen={() => {
                    composerAttachment.closePicker()
                    setIsSkillPickerOpen(false)
                  }}
                />
                <WorkspaceAgentSessionConfig
                  key={descriptor.id}
                  agentName={descriptor.agentName}
                  options={view.configOptions}
                  disabled={!canCompose}
                  pendingOptionId={pendingConfigOptionId}
                  onChange={(configId, value) => {
                    void setSessionConfigOption(configId, value)
                  }}
                  onOpen={() => {
                    composerAttachment.closePicker()
                    setIsSkillPickerOpen(false)
                  }}
                />
              </>
            ) : null}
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
                <IconPlayerStop size={14} stroke={1.8} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                className="workspaceAgentSend"
                disabled={!canPrompt || prompt.trim().length === 0}
                aria-label={t('agent.send')}
                title={t('agent.send')}
              >
                <IconSend2 size={15} stroke={1.8} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  )
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
