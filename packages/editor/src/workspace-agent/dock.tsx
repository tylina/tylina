import IconPlugConnected from '@tabler/icons-react/dist/esm/icons/IconPlugConnected.mjs'
import { useOwnedViewAction } from '../document-tools/use-view-control'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import { useCompactViewport } from '../app/compact-viewport'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react'
import type {
  CSSProperties,
  JSX,
  PointerEvent as ReactPointerEvent
} from 'react'

import type {
  WorkspaceAgentApi,
  WorkspaceAgentPromptAttachment,
  WorkspaceAgentSelectionAttachment,
  WorkspaceAgentSessionStatus
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import type {
  WorkspaceHistoryCaptureContext,
  WorkspaceHistoryReviewTarget
} from '../history/open-request'
import type {
  WorkspaceAgentAttachmentCandidate
} from './attachments'
import type {
  WorkspaceAgentLinkNavigationEntry
} from './link-navigation'
import {
  clampAgentDockWidth,
  createDefaultAgentDockWidth
} from './dock-model'
import type {
  WorkspaceAgentDocumentContext
} from './document-context-model'
import type {
  WorkspaceAgentOpenRequest
} from './selection-context'
import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'
import type {
  WorkspaceAgentContextRequest
} from './context-request'
import type {
  WorkspaceAgentAutomaticContext
} from './automatic-context'

const AGENT_DOCK_WIDTH_STORAGE_KEY = 'tylina.workspaceAgent.width'
const LazyWorkspaceAgentSurface = lazy(async () => {
  const module = await import('./runtime')
  return { default: module.WorkspaceAgentSurface }
})

export function WorkspaceAgentDock({
  api,
  selectionContext,
  automaticContext,
  openRequest,
  workspaceAttachmentCandidates,
  linkNavigationEntries,
  documentContext,
  historyContext,
  workspaceRootPath,
  onShowWorkspaceHistory,
  onLocateWorkspaceEntry,
  onOpenWorkspaceSource,
  onManageAgentConnections,
  isOpen,
  isSuppressed,
  occupiedRightWidth,
  onOpenChange
}: {
  api: WorkspaceAgentApi
  selectionContext?: WorkspaceAgentSelectionAttachment | null
  automaticContext?: WorkspaceAgentAutomaticContext | null
  openRequest: WorkspaceAgentOpenRequest
  workspaceAttachmentCandidates: WorkspaceAgentAttachmentCandidate[]
  linkNavigationEntries: WorkspaceAgentLinkNavigationEntry[]
  documentContext?: WorkspaceAgentDocumentContext | null
  historyContext?: WorkspaceHistoryCaptureContext
  workspaceRootPath: string
  onShowWorkspaceHistory?(target?: WorkspaceHistoryReviewTarget): void
  onLocateWorkspaceEntry?(path: string): void
  onOpenWorkspaceSource?(path: string): void
  onManageAgentConnections?(): void
  isOpen: boolean
  isSuppressed: boolean
  occupiedRightWidth: number
  onOpenChange(isOpen: boolean): void
}): JSX.Element {
  const { t, locale } = useI18n()
  const compact = useCompactViewport()
  const [width, setWidth] = useState(readInitialAgentDockWidth)
  const [status, setStatus] = useState<WorkspaceAgentSessionStatus | null>(null)
  const [newConversationRequest, setNewConversationRequest] = useState(0)
  const [contextRequest, setContextRequest] =
    useState<WorkspaceAgentContextRequest | null>(null)
  const [hasLoadedSurface, setHasLoadedSurface] = useState(isOpen)
  const frameRef = useRef<HTMLDivElement>(null)
  const selectionContextRef = useRef(selectionContext ?? null)
  const workspaceRootPathRef = useRef(workspaceRootPath)
  const previousOpenRequestRef = useRef(openRequest.id)
  const contextRequestIdRef = useRef(0)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const resizeStateRef = useRef<{
    startPointer: number
    startWidth: number
    currentWidth: number
  } | null>(null)

  selectionContextRef.current = selectionContext ?? null
  workspaceRootPathRef.current = workspaceRootPath

  const reveal = useCallback(() => {
    if (!isOpen) {
      const activeElement = document.activeElement
      previousFocusRef.current =
        activeElement instanceof HTMLElement ? activeElement : null
    }
    onOpenChange(true)
  }, [isOpen, onOpenChange])

  const hide = useCallback(() => {
    onOpenChange(false)
    window.requestAnimationFrame(() => {
      const previousFocus = previousFocusRef.current
      if (previousFocus?.isConnected) previousFocus.focus()
    })
  }, [onOpenChange])

  useOwnedViewAction('agent', useCallback((open: boolean) => { if (open) reveal(); else hide() }, [reveal, hide]))

  const revealWithAttachment = useCallback((
    attachment: WorkspaceAgentPromptAttachment | null,
    skillId: WorkspaceAgentSkillId | null = null
  ) => {
    reveal()
    if (!attachment) return
    contextRequestIdRef.current += 1
    setContextRequest({
      id: contextRequestIdRef.current,
      workspaceRootPath: workspaceRootPathRef.current,
      attachment,
      skillId
    })
  }, [reveal])
  const revealWithSelection = useCallback(() => {
    revealWithAttachment(selectionContextRef.current)
  }, [revealWithAttachment])

  useEffect(() => api.onSetPanelOpen((open) => {
    if (open) reveal()
    else hide()
  }), [api, hide, reveal])

  useEffect(
    () => api.onShow(() => revealWithSelection()),
    [api, revealWithSelection]
  )

  useEffect(() => {
    if (previousOpenRequestRef.current === openRequest.id) return
    previousOpenRequestRef.current = openRequest.id
    if (openRequest.toggle && isOpen) hide()
    else revealWithAttachment(openRequest.attachment, openRequest.skillId)
  }, [openRequest, revealWithAttachment, isOpen, hide])

  useEffect(() => {
    if (!isOpen || isSuppressed || compact) return
    const layout = frameRef.current?.parentElement
    if (!layout) return
    const fitWidth = (): void => {
      if (layout.clientWidth <= 0) return
      setWidth((current) =>
        clampAgentDockWidth(current, layout.clientWidth, occupiedRightWidth)
      )
    }
    fitWidth()
    const resizeObserver = new ResizeObserver(fitWidth)
    resizeObserver.observe(layout)
    return () => resizeObserver.disconnect()
  }, [isOpen, isSuppressed, occupiedRightWidth, compact])

  useEffect(() => {
    if (isOpen) setHasLoadedSurface(true)
  }, [isOpen])

  const visible = isOpen && !isSuppressed
  const frameStyle = {
    '--workspace-agent-width': `${width}px`
  } as CSSProperties

  return (
    <div
      ref={frameRef}
      className="workspaceAgentDockFrame"
      data-visible={visible ? 'true' : 'false'}
      data-status={status ?? undefined}
      style={frameStyle}
    >
      <div
        className="workspaceAgentDockResizeHandle"
        aria-hidden={!visible}
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
        onPointerCancel={handleResizePointerUp}
      />
      <aside
        className="workspaceAgentDock"
        aria-label={t('agent.title')}
        aria-hidden={!visible}
        onKeyDown={(event) => {
          if (compact && event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing &&
            !(event.target as Element).closest('[aria-modal="true"]')) {
            event.preventDefault()
            hide()
          }
        }}
      >
        {isOpen || hasLoadedSurface ? (
          <Suspense
            fallback={(
              <div
                className="workspaceAgentSurface"
                data-active={isOpen ? 'true' : 'false'}
                aria-busy="true"
              />
            )}
          >
            <LazyWorkspaceAgentSurface
              api={api}
              workspaceRootPath={workspaceRootPath}
              automaticContext={automaticContext}
              workspaceAttachmentCandidates={workspaceAttachmentCandidates}
              linkNavigationEntries={linkNavigationEntries}
              documentContext={documentContext}
              historyContext={historyContext}
              onShowWorkspaceHistory={onShowWorkspaceHistory}
              onLocateWorkspaceEntry={onLocateWorkspaceEntry}
              onOpenWorkspaceSource={onOpenWorkspaceSource}
              onManageAgentConnections={onManageAgentConnections}
              isActive={isOpen}
              isVisible={visible}
              newConversationRequest={newConversationRequest}
              contextRequest={contextRequest}
              onStatusChange={setStatus}
              headerActions={(
                <div className="workspaceAgentDockActions">
                  {api.manageExternalConnection ? <AgentDockAction
                    label={t('agent.externalConnection')}
                    onClick={() => { void api.manageExternalConnection!({ workspaceRootPath, locale }) }}
                  ><IconPlugConnected size={15} stroke={1.8} /></AgentDockAction> : null}
                  <AgentDockAction
                    label={t('agent.newConversation')}
                    onClick={() => setNewConversationRequest((current) => current + 1)}
                  >
                    <IconPlus size={15} stroke={1.8} />
                  </AgentDockAction>
                  <AgentDockAction label={t('agent.hide')} onClick={hide}>
                    {compact ? <IconChevronDown size={16} stroke={1.8} /> : <IconChevronRight size={16} stroke={1.8} />}
                  </AgentDockAction>
                </div>
              )}
            />
          </Suspense>
        ) : null}
      </aside>
    </div>
  )

  function handleResizePointerDown(
    event: ReactPointerEvent<HTMLDivElement>
  ): void {
    if (!visible) return
    resizeStateRef.current = {
      startPointer: event.clientX,
      startWidth: width,
      currentWidth: width
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
  }

  function handleResizePointerMove(
    event: ReactPointerEvent<HTMLDivElement>
  ): void {
    const resizeState = resizeStateRef.current
    const layout = frameRef.current?.parentElement
    if (!resizeState || !layout) return
    const desiredWidth =
      resizeState.startWidth + resizeState.startPointer - event.clientX
    const nextWidth = clampAgentDockWidth(
      desiredWidth,
      layout.clientWidth,
      occupiedRightWidth
    )
    resizeState.currentWidth = nextWidth
    setWidth(nextWidth)
  }

  function handleResizePointerUp(
    event: ReactPointerEvent<HTMLDivElement>
  ): void {
    const resizeState = resizeStateRef.current
    if (!resizeState) return
    resizeStateRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    persistAgentDockWidth(resizeState.currentWidth)
  }
}

function AgentDockAction({
  label,
  onClick,
  children
}: {
  label: string
  onClick(): void
  children: JSX.Element
}): JSX.Element {
  return (
    <button
      type="button"
      className="workspaceAgentDockAction"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function readInitialAgentDockWidth(): number {
  try {
    const storedWidth = Number(
      window.localStorage.getItem(AGENT_DOCK_WIDTH_STORAGE_KEY)
    )
    if (Number.isFinite(storedWidth) && storedWidth > 0) return storedWidth
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
  return createDefaultAgentDockWidth(window.innerWidth)
}

function persistAgentDockWidth(width: number): void {
  try {
    window.localStorage.setItem(AGENT_DOCK_WIDTH_STORAGE_KEY, String(width))
  } catch {
    // Resizing should remain usable when localStorage is unavailable.
  }
}
