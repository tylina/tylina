import {
  IconAlertCircle,
  IconArrowsMove,
  IconBrain,
  IconCheck,
  IconChevronDown,
  IconFilePencil,
  IconFileSearch,
  IconPaperclip,
  IconPlayerStop,
  IconSearch,
  IconSend2,
  IconShieldCheck,
  IconSparkles,
  IconSwitchHorizontal,
  IconTerminal2,
  IconTool,
  IconTrash,
  IconWorld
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

import {
  createWorkspacePathBasename,
  createWorkspacePathKey
} from '../../../shared/workspace-path'
import type {
  WorkspaceAgentApi,
  WorkspaceAgentPromptAttachment,
  WorkspaceAgentSelectionAttachment,
  WorkspaceAgentSessionDescriptor,
  WorkspaceAgentSessionStatus,
  WorkspaceAgentToolKind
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
import { WorkspaceAgentAttachmentPicker } from './attachment-picker'
import {
  AgentAttachmentIcon,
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
  reduceWorkspaceAgentView,
  type WorkspaceAgentTranscriptItem,
  type WorkspaceAgentViewState
} from './model'
import { useWorkspaceAgentSessions } from './session-controller'
import {
  WorkspaceAgentNoConversation,
  WorkspaceAgentSessionSwitcher
} from './session-switcher'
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
  const {
    sessions,
    activeSession,
    activeSessionId,
    isStarting,
    startError,
    startConversation,
    selectSession,
    closeSession,
    updateSession
  } = useWorkspaceAgentSessions({
    api,
    workspaceRootPath,
    documentContext,
    isActive,
    newConversationRequest,
    onStatusChange
  })
  const [isAttachmentDropActive, setIsAttachmentDropActive] = useState(false)
  const [isAttachmentPickerOpen, setIsAttachmentPickerOpen] = useState(false)
  const previousContextRequestRef = useRef(0)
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
  activeSessionIdRef.current = activeSessionId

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

  const status = view?.status ?? descriptor?.status ??
    (!activeSession && isStarting ? 'connecting' : null)
  const canPrompt = status === 'ready'
  const canCompose =
    status === 'ready' || status === 'running' || status === 'cancelling'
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
          onSelect={selectSession}
          onClose={handleCloseSession}
          onNewConversation={() => void startConversation()}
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
        {isStarting && !view ? (
          <AgentLoading label={t('agent.connecting')} />
        ) : null}
        {!view && !isStarting ? (
          <WorkspaceAgentNoConversation
            disabled={isStarting}
            onStart={() => void startConversation()}
          />
        ) : null}
        {status === 'auth-required' && descriptor ? (
          <AgentAuthentication
            descriptor={descriptor}
            onAuthenticate={(methodId) => void authenticate(methodId)}
          />
        ) : null}
        {view && view.transcript.length === 0 &&
        status !== 'auth-required' ? (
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
        {view?.error ? (
          <AgentError message={view.error} />
        ) : null}
        {localError ? <AgentError message={localError} /> : null}
        {startError ? <AgentError message={startError} /> : null}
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
        <textarea
          ref={promptRef}
          value={prompt}
          rows={1}
          disabled={!canCompose}
          aria-label={t('agent.promptPlaceholder')}
          placeholder={status === 'auth-required'
            ? t('agent.authenticateFirst')
            : status === 'running' || status === 'cancelling'
              ? t('agent.draftWhileWorking')
              : singleSelectionAttachment
                ? t('agent.selectionPromptPlaceholder')
                : t('agent.promptPlaceholder')}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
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
      </form>
    </div>
  )
}

function AgentLoading({ label }: { label: string }): JSX.Element {
  return (
    <div className="workspaceAgentLoading">
      <IconSparkles size={16} stroke={1.7} aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

function AgentAuthentication({
  descriptor,
  onAuthenticate
}: {
  descriptor: WorkspaceAgentSessionDescriptor
  onAuthenticate(methodId: string): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <section className="workspaceAgentAuthentication">
      <IconShieldCheck size={22} stroke={1.5} aria-hidden="true" />
      <strong>{t('agent.authTitle')}</strong>
      <p>{t('agent.authDescription')}</p>
      <div>
        {descriptor.authMethods.length > 0
          ? descriptor.authMethods.map((method) => (
              <button
                key={method.id}
                type="button"
                onClick={() => onAuthenticate(method.id)}
              >
                <span>{method.name}</span>
                {method.description ? <small>{method.description}</small> : null}
              </button>
            ))
          : <small>{t('agent.authUnavailable')}</small>}
      </div>
    </section>
  )
}

function AgentPlan({
  entries
}: {
  entries: WorkspaceAgentViewState['plan']
}): JSX.Element {
  const { t } = useI18n()
  return (
    <details className="workspaceAgentPlan" open>
      <summary>
        <IconBrain size={14} stroke={1.7} aria-hidden="true" />
        <span>{t('agent.plan')}</span>
        <IconChevronDown
          className="workspaceAgentDisclosure"
          size={13}
          stroke={1.8}
          aria-hidden="true"
        />
      </summary>
      <ol>
        {entries.map((entry, index) => (
          <li key={`${index}:${entry.content}`} data-status={entry.status}>
            <span aria-hidden="true">
              {entry.status === 'completed'
                ? <IconCheck size={12} stroke={2} />
                : index + 1}
            </span>
            <p>{entry.content}</p>
          </li>
        ))}
      </ol>
    </details>
  )
}

function AgentTranscriptItem({
  item,
  onRespondPermission
}: {
  item: WorkspaceAgentTranscriptItem
  onRespondPermission(requestId: string, optionId: string | null): void
}): JSX.Element {
  const { t } = useI18n()
  if (item.type === 'message') {
    if (item.role === 'thought') {
      return (
        <details className="workspaceAgentThought">
          <summary>
            <IconBrain size={13} stroke={1.7} aria-hidden="true" />
            <span>{t('agent.thinking')}</span>
            <IconChevronDown
              className="workspaceAgentDisclosure"
              size={12}
              stroke={1.8}
              aria-hidden="true"
            />
          </summary>
          <p>{item.text}</p>
        </details>
      )
    }
    return (
      <div className="workspaceAgentMessage" data-role={item.role}>
        {item.role === 'user' ? (
          <div className="workspaceAgentMessageBody">
            <p>{item.text}</p>
            {item.attachments.length > 0 ? (
              <div className="workspaceAgentMessageContext">
                {item.attachments.map((attachment) => (
                  <span key={createAttachmentKey(attachment)}>
                    <AgentAttachmentIcon attachment={attachment} size={12} />
                    {attachment.kind === 'selection'
                      ? formatSelectionLocation(attachment, t)
                      : attachment.path}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        ) : <p>{item.text}</p>}
      </div>
    )
  }
  if (item.type === 'tool') {
    return (
      <div className="workspaceAgentToolCall" data-status={item.status ?? 'pending'}>
        <span className="workspaceAgentToolIcon" aria-hidden="true">
          <AgentToolIcon kind={item.kind} />
        </span>
        <span className="workspaceAgentToolText">
          <strong>{item.title}</strong>
          {item.locations.length ? (
            <small>
              {item.locations.map((location) =>
                `${createWorkspacePathBasename(location.path) || location.path}${
                  location.line === null ? '' : `:${location.line}`
                }`
              ).join(', ')}
            </small>
          ) : null}
        </span>
        <span className="workspaceAgentToolStatus" aria-hidden="true" />
      </div>
    )
  }
  return (
    <section className="workspaceAgentPermission">
      <div className="workspaceAgentPermissionTitle">
        <IconShieldCheck size={16} stroke={1.7} aria-hidden="true" />
        <span>
          <small>{t('agent.permissionRequired')}</small>
          <strong>{item.title}</strong>
        </span>
      </div>
      {item.selectedOptionId === undefined ? (
        <div className="workspaceAgentPermissionActions">
          {item.options.map((option) => (
            <button
              key={option.id}
              type="button"
              data-kind={option.kind}
              onClick={() => onRespondPermission(item.requestId, option.id)}
            >
              {option.name}
            </button>
          ))}
          <button
            type="button"
            data-kind="cancel"
            onClick={() => onRespondPermission(item.requestId, null)}
          >
            {t('agent.permissionCancel')}
          </button>
        </div>
      ) : (
        <small className="workspaceAgentPermissionResolved">
          <IconCheck size={12} stroke={2} aria-hidden="true" />
          {t('agent.permissionResolved')}
        </small>
      )}
    </section>
  )
}

function AgentToolIcon({
  kind
}: {
  kind: WorkspaceAgentToolKind | null
}): JSX.Element {
  const iconProps = { size: 14, stroke: 1.8 }
  switch (kind) {
    case 'read':
      return <IconFileSearch {...iconProps} />
    case 'edit':
      return <IconFilePencil {...iconProps} />
    case 'delete':
      return <IconTrash {...iconProps} />
    case 'move':
      return <IconArrowsMove {...iconProps} />
    case 'search':
      return <IconSearch {...iconProps} />
    case 'execute':
      return <IconTerminal2 {...iconProps} />
    case 'think':
      return <IconBrain {...iconProps} />
    case 'fetch':
      return <IconWorld {...iconProps} />
    case 'switch_mode':
      return <IconSwitchHorizontal {...iconProps} />
    default:
      return <IconTool {...iconProps} />
  }
}

function AgentError({ message }: { message: string }): JSX.Element {
  return (
    <div className="workspaceAgentError" role="alert">
      <IconAlertCircle size={15} stroke={1.8} aria-hidden="true" />
      <span>{message}</span>
    </div>
  )
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
