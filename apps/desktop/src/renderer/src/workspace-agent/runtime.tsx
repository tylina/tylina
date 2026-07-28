import {
  IconAlertCircle,
  IconArrowsMove,
  IconBrain,
  IconCheck,
  IconChevronDown,
  IconFile,
  IconFilePencil,
  IconFileSearch,
  IconFolder,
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
  IconWorld,
  IconX
} from '@tabler/icons-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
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
  WorkspaceAgentAttachmentSummary,
  WorkspaceAgentEvent,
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
  mergeWorkspaceAgentPromptAttachments,
  resolveWorkspaceAgentAttachmentDrop,
  type WorkspaceAgentAttachmentCandidate
} from './attachments'
import { WorkspaceAgentAttachmentPicker } from './attachment-picker'
import {
  createWorkspaceAgentViewState,
  reduceWorkspaceAgentView,
  type WorkspaceAgentTranscriptItem,
  type WorkspaceAgentViewState
} from './model'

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
  isActive: boolean
  isVisible: boolean
  newConversationRequest: number
  contextRequest?: WorkspaceAgentContextRequest | null
  onStatusChange(status: WorkspaceAgentSessionStatus | null): void
  headerActions?: ReactNode
}): JSX.Element {
  const { t } = useI18n()
  const [descriptor, setDescriptor] =
    useState<WorkspaceAgentSessionDescriptor | null>(null)
  const [view, setView] = useState<WorkspaceAgentViewState | null>(null)
  const [prompt, setPrompt] = useState('')
  const [promptAttachments, setPromptAttachments] =
    useState<WorkspaceAgentPromptAttachment[]>([])
  const [isAttachmentDropActive, setIsAttachmentDropActive] = useState(false)
  const [isAttachmentPickerOpen, setIsAttachmentPickerOpen] = useState(false)
  const [isStarting, setIsStarting] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const sessionIdRef = useRef<string | null>(null)
  const creationRef = useRef(0)
  const didActivateRef = useRef(false)
  const previousNewConversationRequestRef = useRef(newConversationRequest)
  const previousContextRequestRef = useRef(0)
  const eventQueueRef = useRef<WorkspaceAgentEvent[]>([])
  const eventFrameRef = useRef<number | null>(null)
  const transcriptRef = useRef<HTMLDivElement>(null)
  const followLatestRef = useRef(true)
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const attachmentDragDepthRef = useRef(0)

  const flushEventQueue = useCallback(() => {
    eventFrameRef.current = null
    const queued = eventQueueRef.current
    eventQueueRef.current = []
    if (queued.length === 0) return
    setView((current) => {
      if (!current) return current
      return queued.reduce(
        (next, event) => reduceWorkspaceAgentView(next, { type: 'event', event }),
        current
      )
    })
  }, [])

  const startConversation = useCallback(async () => {
    const creation = creationRef.current + 1
    creationRef.current = creation
    const previousSessionId = sessionIdRef.current
    sessionIdRef.current = null
    setDescriptor(null)
    setView(null)
    setPrompt('')
    setPromptAttachments([])
    setIsAttachmentDropActive(false)
    setIsAttachmentPickerOpen(false)
    attachmentDragDepthRef.current = 0
    setLocalError(null)
    setIsStarting(true)
    onStatusChange('connecting')
    if (previousSessionId) {
      void api.close({ sessionId: previousSessionId }).catch(() => undefined)
    }
    try {
      const nextDescriptor = await api.create({ workspaceRootPath })
      if (creationRef.current !== creation) {
        void api.close({ sessionId: nextDescriptor.id }).catch(() => undefined)
        return
      }
      sessionIdRef.current = nextDescriptor.id
      setDescriptor(nextDescriptor)
      setView(createWorkspaceAgentViewState(nextDescriptor))
      setIsStarting(false)
      onStatusChange(nextDescriptor.status)
      window.requestAnimationFrame(() => promptRef.current?.focus())
    } catch (error) {
      if (creationRef.current !== creation) return
      setIsStarting(false)
      onStatusChange('error')
      setLocalError(t('agent.startFailed', { message: formatError(error) }))
    }
  }, [api, onStatusChange, t, workspaceRootPath])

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

  useEffect(() => {
    if (!contextRequest || contextRequest.id === previousContextRequestRef.current) {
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
    setPromptAttachments((current) =>
      appendWorkspaceAgentPromptAttachment(current, contextRequest.attachment)
    )
    setLocalError(null)
    window.requestAnimationFrame(() => promptRef.current?.focus())
  }, [contextRequest, descriptor?.workspaceRootPath, t, workspaceRootPath])

  useEffect(() => api.onEvent((event) => {
    if (event.sessionId !== sessionIdRef.current) return
    if (event.type === 'session-state') onStatusChange(event.status)
    eventQueueRef.current.push(event)
    if (eventFrameRef.current === null) {
      eventFrameRef.current = window.requestAnimationFrame(flushEventQueue)
    }
  }), [api, flushEventQueue, onStatusChange])

  useEffect(() => () => {
    creationRef.current += 1
    if (eventFrameRef.current !== null) {
      window.cancelAnimationFrame(eventFrameRef.current)
    }
    const sessionId = sessionIdRef.current
    if (sessionId) void api.close({ sessionId }).catch(() => undefined)
  }, [api])

  useLayoutEffect(() => {
    const transcript = transcriptRef.current
    if (!isVisible || !isActive || !transcript || !followLatestRef.current) return
    transcript.scrollTop = transcript.scrollHeight
  }, [isActive, isVisible, view?.lastSequence])

  useLayoutEffect(() => {
    const textarea = promptRef.current
    if (!textarea || !isActive || !isVisible) return
    textarea.style.height = '0px'
    textarea.style.height = `${Math.min(144, Math.max(38, textarea.scrollHeight))}px`
  }, [isActive, isVisible, prompt])

  const submitPrompt = useCallback(async () => {
    const sessionId = sessionIdRef.current
    const text = prompt.trim()
    if (!sessionId || !text || view?.status !== 'ready') return
    const attachments = promptAttachments
    setPrompt('')
    setPromptAttachments([])
    setIsAttachmentPickerOpen(false)
    setLocalError(null)
    followLatestRef.current = true
    try {
      await api.prompt(attachments.length > 0
        ? { sessionId, prompt: text, attachments }
        : { sessionId, prompt: text })
    } catch (error) {
      setPrompt((current) => current.length > 0 ? current : text)
      setPromptAttachments((current) =>
        mergeWorkspaceAgentPromptAttachments(attachments, current)
      )
      setLocalError(t('agent.requestFailed', { message: formatError(error) }))
      window.requestAnimationFrame(() => promptRef.current?.focus())
    }
  }, [api, prompt, promptAttachments, t, view?.status])

  const authenticate = useCallback(async (methodId: string) => {
    const sessionId = sessionIdRef.current
    if (!sessionId) return
    setLocalError(null)
    onStatusChange('connecting')
    setView((current) => current ? { ...current, status: 'connecting' } : current)
    try {
      await api.authenticate({ sessionId, methodId })
    } catch (error) {
      setLocalError(t('agent.requestFailed', { message: formatError(error) }))
    }
  }, [api, onStatusChange, t])

  const cancel = useCallback(async () => {
    const sessionId = sessionIdRef.current
    if (!sessionId) return
    try {
      await api.cancel({ sessionId })
    } catch (error) {
      setLocalError(t('agent.requestFailed', { message: formatError(error) }))
    }
  }, [api, t])

  const respondPermission = useCallback(async (
    requestId: string,
    optionId: string | null
  ) => {
    const sessionId = sessionIdRef.current
    if (!sessionId) return
    setView((current) => current
      ? reduceWorkspaceAgentView(current, {
          type: 'permission-resolved',
          requestId,
          optionId
        })
      : current)
    try {
      await api.respondPermission({ sessionId, requestId, optionId })
    } catch (error) {
      setLocalError(t('agent.requestFailed', { message: formatError(error) }))
    }
  }, [api, t])

  const status = view?.status ?? descriptor?.status ??
    (isStarting ? 'connecting' : null)
  const canPrompt = status === 'ready'
  const canCompose =
    status === 'ready' || status === 'running' || status === 'cancelling'
  const sessionWorkspaceRootPath =
    descriptor?.workspaceRootPath ?? workspaceRootPath
  const isSessionForCurrentWorkspace =
    createWorkspacePathKey(sessionWorkspaceRootPath) ===
    createWorkspacePathKey(workspaceRootPath)
  const hasPromptAttachments = promptAttachments.length > 0
  const singleSelectionAttachment =
    promptAttachments.length === 1 &&
    promptAttachments[0]?.kind === 'selection'
      ? promptAttachments[0]
      : null

  useEffect(() => {
    if (!isSessionForCurrentWorkspace) setIsAttachmentPickerOpen(false)
  }, [isSessionForCurrentWorkspace])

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
    setPromptAttachments((current) =>
      appendWorkspaceAgentPromptAttachment(current, result.attachment)
    )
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
    setPromptAttachments((current) =>
      appendWorkspaceAgentPromptAttachment(current, {
        kind: 'workspace-entry',
        path: candidate.path,
        entryKind: candidate.entryKind
      })
    )
    setLocalError(null)
  }, [isSessionForCurrentWorkspace, t])

  return (
    <div
      className="workspaceAgentSurface"
      data-active={isActive ? 'true' : 'false'}
      data-attachment-picker={isAttachmentPickerOpen ? 'true' : undefined}
      role="tabpanel"
      aria-hidden={!isActive}
    >
      <header className="workspaceAgentHeader">
        <div className="workspaceAgentIdentity">
          <span className="workspaceAgentMark" aria-hidden="true">
            <IconSparkles size={15} stroke={1.8} />
          </span>
          <span>
            <strong>{view?.title ?? descriptor?.agentName ?? t('agent.title')}</strong>
            <small>
              {t('agent.workspace', {
                name: createWorkspacePathBasename(
                  view?.cwd ?? descriptor?.cwd ?? workspaceRootPath
                ) || t('agent.draft')
              })}
            </small>
          </span>
        </div>
        <div className="workspaceAgentHeaderMeta">
          {status === 'running' || status === 'cancelling' ? (
            <span className="workspaceAgentHeaderStatus">
              <span aria-hidden="true" />
              {t('agent.working')}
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
          followLatestRef.current =
            element.scrollHeight - element.scrollTop - element.clientHeight <=
            SCROLL_FOLLOW_THRESHOLD
        }}
      >
        {isStarting ? <AgentLoading label={t('agent.connecting')} /> : null}
        {!isStarting && status === 'auth-required' && descriptor ? (
          <AgentAuthentication
            descriptor={descriptor}
            onAuthenticate={(methodId) => void authenticate(methodId)}
          />
        ) : null}
        {!isStarting && view && view.transcript.length === 0 &&
        status !== 'auth-required' ? (
          <div
            className="workspaceAgentWelcome"
            data-context={hasPromptAttachments ? 'attachment' : undefined}
          >
            <span className="workspaceAgentWelcomeIcon" aria-hidden="true">
              {singleSelectionAttachment
                ? <IconFilePencil size={22} stroke={1.5} />
                : hasPromptAttachments
                  ? <IconPaperclip size={22} stroke={1.5} />
                : <IconSparkles size={22} stroke={1.5} />}
            </span>
            <strong>
              {singleSelectionAttachment
                ? t('agent.selectionReadyTitle')
                : hasPromptAttachments
                  ? t('agent.attachmentsReadyTitle')
                  : t('agent.emptyTitle')}
            </strong>
            <p>
              {singleSelectionAttachment
                ? t('agent.selectionReadyDescription', {
                    location: formatSelectionLocation(singleSelectionAttachment, t)
                  })
                : hasPromptAttachments
                  ? t('agent.attachmentsReadyDescription', {
                      count: promptAttachments.length
                    })
                : t('agent.emptyDescription')}
            </p>
          </div>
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
      </div>

      {isAttachmentPickerOpen ? (
        <WorkspaceAgentAttachmentPicker
          candidates={workspaceAttachmentCandidates}
          attachments={promptAttachments}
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
        {promptAttachments.length > 0 ? (
          <div className="workspaceAgentComposerContexts">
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

function AgentComposerAttachment({
  attachment,
  onRemove
}: {
  attachment: WorkspaceAgentPromptAttachment
  onRemove(): void
}): JSX.Element {
  const { t } = useI18n()
  const isSelection = attachment.kind === 'selection'
  const name = createWorkspacePathBasename(
    isSelection ? attachment.filePath : attachment.path
  ) || (isSelection ? attachment.filePath : attachment.path)
  const detail = isSelection
    ? createSelectionPreview(attachment.source)
    : `${attachment.path} · ${
        t(attachment.entryKind === 'folder'
          ? 'agent.attachmentFolder'
          : 'agent.attachmentFile')
      }`
  return (
    <div className="workspaceAgentComposerContext" data-kind={attachment.kind}>
      <span className="workspaceAgentComposerContextIcon" aria-hidden="true">
        <AgentAttachmentIcon attachment={attachment} size={14} />
      </span>
      <span className="workspaceAgentComposerContextText">
        <strong>
          {isSelection ? formatSelectionLocation(attachment, t) : name}
        </strong>
        <small>{detail}</small>
      </span>
      <button
        type="button"
        aria-label={t('agent.removeAttachment', { name })}
        title={t('agent.removeAttachment', { name })}
        onClick={onRemove}
      >
        <IconX size={13} stroke={1.8} aria-hidden="true" />
      </button>
    </div>
  )
}

function AgentAttachmentIcon({
  attachment,
  size
}: {
  attachment: WorkspaceAgentPromptAttachment | WorkspaceAgentAttachmentSummary
  size: number
}): JSX.Element {
  if (attachment.kind === 'selection') {
    return <IconFilePencil size={size} stroke={1.7} />
  }
  return attachment.entryKind === 'folder'
    ? <IconFolder size={size} stroke={1.7} />
    : <IconFile size={size} stroke={1.7} />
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

function formatSelectionLocation(
  context: {
    filePath: string
    startLine: number
    endLine: number
  },
  t: ReturnType<typeof useI18n>['t']
): string {
  const fileName = createWorkspacePathBasename(context.filePath) || context.filePath
  return context.startLine === context.endLine
    ? t('agent.selectionLocationLine', {
        file: fileName,
        line: context.startLine
      })
    : t('agent.selectionLocationLines', {
        file: fileName,
        start: context.startLine,
        end: context.endLine
      })
}

function createSelectionPreview(source: string): string {
  let lineStart = 0
  while (lineStart <= source.length) {
    const lineEnd = source.indexOf('\n', lineStart)
    const line = source.slice(
      lineStart,
      lineEnd < 0 ? source.length : lineEnd
    ).trim()
    if (line.length > 0) {
      return line.length <= 90 ? line : `${line.slice(0, 89)}…`
    }
    if (lineEnd < 0) break
    lineStart = lineEnd + 1
  }
  return ''
}

function createAttachmentKey(
  attachment: WorkspaceAgentPromptAttachment | WorkspaceAgentAttachmentSummary
): string {
  return attachment.kind === 'selection'
    ? `${attachment.kind}:${attachment.filePath}:${attachment.startLine}:${
        attachment.endLine
      }`
    : `${attachment.kind}:${attachment.entryKind}:${attachment.path}`
}
