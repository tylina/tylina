import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import IconHistory from '@tabler/icons-react/dist/esm/icons/IconHistory.mjs'
import IconLoader2 from '@tabler/icons-react/dist/esm/icons/IconLoader2.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react'
import type { JSX } from 'react'

import { createWorkspacePathBasename } from '@tylina/editor-host/workspace-path'
import { useI18n } from '../app/locale'
import type {
  WorkspaceAgentConversationState
} from './session-state'
import {
  WorkspaceAgentSessionHistory
} from './session-history'
import type {
  WorkspaceAgentSessionHistoryState
} from './session-controller'

export function WorkspaceAgentSessionSwitcher({
  sessions,
  activeSessionId,
  isStarting,
  isRestoring,
  sessionHistory,
  savedHistorySourceId = null,
  onSelect,
  onClose,
  onNewConversation,
  onLoadSessionHistory,
  onRestoreConversation,
  onDeleteConversation
}: {
  sessions: WorkspaceAgentConversationState[]
  activeSessionId: string | null
  isStarting: boolean
  isRestoring: boolean
  sessionHistory: WorkspaceAgentSessionHistoryState
  savedHistorySourceId?: string | null
  onSelect(sessionId: string): void
  onClose(sessionId: string): void
  onNewConversation(): void
  onLoadSessionHistory(sessionId: string, cursor?: string | null): void
  onRestoreConversation(
    sourceSessionId: string,
    agentSessionId: string
  ): Promise<boolean>
  onDeleteConversation(
    sourceSessionId: string,
    agentSessionId: string
  ): Promise<boolean>
}): JSX.Element {
  const { locale, t } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const [view, setView] = useState<'sessions' | 'history'>('sessions')
  const [restoringRecentId, setRestoringRecentId] =
    useState<string | null>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const openerRef = useRef<HTMLButtonElement | null>(null)
  const activeSession = sessions.find(
    (session) => session.descriptor.id === activeSessionId
  ) ?? null
  const historySourceId = savedHistorySourceId ?? (activeSession?.descriptor.capabilities.listSessions ? activeSession.descriptor.id : null)
  const historyLabel = savedHistorySourceId ? t('agent.savedInWorkspace') : activeSession?.descriptor.agentName ?? ''
  const activeTitle = activeSession
    ? createSessionTitle(activeSession, t)
    : t('agent.title')
  const isCurrentHistory =
    sessionHistory.sourceSessionId === historySourceId
  const recentSessions = isCurrentHistory
    ? sessionHistory.sessions
      .filter((session) => session.localSessionId === null)
      .slice(0, 3)
    : []
  const isLoadingRecent = Boolean(
    historySourceId &&
    (!isCurrentHistory || sessionHistory.status === 'loading') &&
    recentSessions.length === 0
  )
  const closeMenu = useCallback((): void => {
    setIsOpen(false)
    setView('sessions')
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const handlePointerDown = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        !frameRef.current?.contains(event.target)
      ) {
        closeMenu()
      }
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => document.removeEventListener(
      'pointerdown',
      handlePointerDown,
      true
    )
  }, [closeMenu, isOpen])

  useEffect(() => {
    if (
      !isOpen ||
      view !== 'sessions' ||
      !historySourceId ||
      (
        isCurrentHistory &&
        (
          sessionHistory.status === 'loading' ||
          sessionHistory.status === 'ready'
        )
      )
    ) return
    onLoadSessionHistory(historySourceId!)
  }, [
    historySourceId,
    isCurrentHistory,
    isOpen,
    onLoadSessionHistory,
    sessionHistory.status,
    view
  ])

  return (
    <div
      ref={frameRef}
      className="workspaceAgentSessionSwitcher"
      data-agent-session-switcher
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !isOpen) return
        event.preventDefault()
        const opener = openerRef.current ?? triggerRef.current
        closeMenu()
        opener?.focus()
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="workspaceAgentIdentity"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={(event) => {
          openerRef.current = event.currentTarget
          if (isOpen) closeMenu()
          else setIsOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          openerRef.current = event.currentTarget
          setIsOpen(true)
          window.requestAnimationFrame(() => {
            focusMenuItem(
              menuRef.current,
              event.key === 'ArrowDown' ? 0 : -1
            )
          })
        }}
      >
        <span className="workspaceAgentMark" aria-hidden="true">
          <IconSparkles size={15} stroke={1.8} />
        </span>
        <span>
          <strong>
            {activeTitle}
          </strong>
          <small>
            {activeSession
              ? t('agent.sessionLocation', {
                  agent: activeSession.descriptor.agentName,
                  workspace:
                    activeSession.descriptor.workspaceLabel || createWorkspacePathBasename(activeSession.view.cwd) ||
                    t('agent.draft')
                })
              : isStarting
                ? t('agent.connecting')
                : t('agent.noConversations')}
          </small>
        </span>
        <IconChevronDown
          className="workspaceAgentSessionChevron"
          size={13}
          stroke={1.8}
          aria-hidden="true"
        />
      </button>

      {historySourceId ? <button type="button" className="workspaceAgentHistoryShortcut"
        aria-label={t('agent.previousConversations')} title={t('agent.previousConversations')}
        aria-haspopup="dialog" aria-expanded={isOpen && view === 'history'}
        onClick={(event) => {
          openerRef.current = event.currentTarget
          if (isOpen && view === 'history') closeMenu()
          else {
            setView('history')
            setIsOpen(true)
            onLoadSessionHistory(historySourceId)
          }
        }}>
        <IconHistory size={16} stroke={1.7} aria-hidden="true" />
      </button> : null}

      {isOpen ? (
        <div
          ref={menuRef}
          className="workspaceAgentSessionMenu"
          role={view === 'sessions' ? 'menu' : 'dialog'}
          aria-label={view === 'history'
            ? t('agent.previousConversations')
            : undefined}
          onKeyDown={(event) => {
            if (view !== 'sessions') return
            if (
              event.key !== 'ArrowDown' &&
              event.key !== 'ArrowUp' &&
              event.key !== 'Home' &&
              event.key !== 'End'
            ) return
            event.preventDefault()
            const menuItems = getMenuItems(menuRef.current)
            const currentIndex = menuItems.indexOf(
              document.activeElement as HTMLElement
            )
            const nextIndex = event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? -1
                : currentIndex + (event.key === 'ArrowDown' ? 1 : -1)
            focusMenuItem(menuRef.current, nextIndex)
          }}
        >
          {view === 'history' && historySourceId ? (
            <WorkspaceAgentSessionHistory
              history={sessionHistory}
              sourceSessionId={historySourceId}
              agentName={historyLabel}
              isRestoring={isRestoring}
              onBack={() => setView('sessions')}
              onRefresh={() => onLoadSessionHistory(
                historySourceId!
              )}
              onLoadMore={(cursor) => onLoadSessionHistory(
                historySourceId!,
                cursor
              )}
              onSelectOpen={onSelect}
              onRestore={(agentSessionId) => onRestoreConversation(
                historySourceId!,
                agentSessionId
              )}
              onDelete={(agentSessionId) => onDeleteConversation(
                historySourceId!,
                agentSessionId
              )}
              onRequestClose={closeMenu}
            />
          ) : (
            <>
              <div className="workspaceAgentSessionMenuTitle">
                <strong>{t('agent.conversations')}</strong>
                <span>{sessions.length}</span>
              </div>
              <div className="workspaceAgentSessionList">
                {sessions.map((session) => {
                  const isSelected = session.descriptor.id === activeSessionId
                  const status = session.view.status
                  const title = createSessionTitle(session, t)
                  return (
                    <div
                      key={session.descriptor.id}
                      className="workspaceAgentSessionRow"
                      data-active={isSelected ? 'true' : undefined}
                      data-status={status}
                    >
                      <button
                        type="button"
                        className="workspaceAgentSessionSelect"
                        role="menuitemradio"
                        aria-checked={isSelected}
                        onClick={() => {
                          onSelect(session.descriptor.id)
                          closeMenu()
                        }}
                      >
                        <span
                          className="workspaceAgentSessionStatusDot"
                          aria-hidden="true"
                        />
                        <span>
                          <strong>{title}</strong>
                          <small>
                            {t('agent.sessionLocation', {
                              agent: session.descriptor.agentName,
                              workspace:
                                session.descriptor.workspaceLabel || createWorkspacePathBasename(session.view.cwd) ||
                                t('agent.draft')
                            })}
                          </small>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="workspaceAgentSessionClose"
                        aria-label={t('agent.closeConversation', {
                          title
                        })}
                        title={t('agent.closeConversation', {
                          title
                        })}
                        onClick={() => onClose(session.descriptor.id)}
                      >
                        <IconX size={13} stroke={1.8} aria-hidden="true" />
                      </button>
                    </div>
                  )
                })}
                {isStarting ? (
                  <div
                    className="workspaceAgentSessionPending"
                    role="status"
                  >
                    <span aria-hidden="true" />
                    {t('agent.connecting')}
                  </div>
                ) : null}
                {sessions.length === 0 && !isStarting ? (
                  <p className="workspaceAgentSessionEmpty">
                    {t('agent.noConversations')}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                className="workspaceAgentSessionNew"
                role="menuitem"
                disabled={isStarting}
                onClick={() => {
                  onNewConversation()
                  closeMenu()
                }}
              >
                <IconPlus size={14} stroke={1.8} aria-hidden="true" />
                {t('agent.newConversation')}
              </button>
              {historySourceId ? (
                <>
                  {isLoadingRecent || recentSessions.length > 0 ? (
                    <section className="workspaceAgentRecentSessions">
                      <strong>{t('agent.recentConversationsFor', {
                        agent: historyLabel
                      })}</strong>
                      {isLoadingRecent ? (
                        <div
                          className="workspaceAgentRecentSessionsLoading"
                          aria-label={t('history.loading')}
                        >
                          <span />
                          <span />
                          <span />
                        </div>
                      ) : recentSessions.map((session) => {
                        const title = session.title ??
                          t('agent.untitledPastConversation')
                        const isRestoringRecent =
                          restoringRecentId === session.agentSessionId
                        return (
                          <button
                            key={session.agentSessionId}
                            type="button"
                            role="menuitem"
                            disabled={isRestoring || restoringRecentId !== null}
                            onClick={() => {
                              setRestoringRecentId(session.agentSessionId)
                              void onRestoreConversation(
                                historySourceId!,
                                session.agentSessionId
                              ).then((restored) => {
                                if (restored) closeMenu()
                              }).finally(() => setRestoringRecentId(null))
                            }}
                          >
                            <span aria-hidden="true">
                              {isRestoringRecent ? (
                                <IconLoader2 size={13} stroke={1.8} />
                              ) : (
                                <IconHistory size={13} stroke={1.7} />
                              )}
                            </span>
                            <span>
                              <strong>{title}</strong>
                              <small>
                                {session.updatedAt
                                  ? formatRecentSessionTimestamp(
                                      session.updatedAt,
                                      locale
                                    )
                                  : t('agent.unknownSessionDate')}
                              </small>
                            </span>
                          </button>
                        )
                      })}
                    </section>
                  ) : null}
                  <button
                    type="button"
                    className="workspaceAgentSessionHistoryOpenButton"
                    role="menuitem"
                    disabled={isRestoring}
                    onClick={() => {
                      setView('history')
                      onLoadSessionHistory(historySourceId!)
                    }}
                  >
                    <IconHistory size={14} stroke={1.75} aria-hidden="true" />
                    <span>{t('agent.moreConversations')}</span>
                    <IconChevronRight
                      size={13}
                      stroke={1.7}
                      aria-hidden="true"
                    />
                  </button>
                </>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}

export function WorkspaceAgentNoConversation({
  disabled,
  onStart
}: {
  disabled: boolean
  onStart(): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div className="workspaceAgentNoConversation">
      <span className="workspaceAgentWelcomeIcon" aria-hidden="true">
        <IconSparkles size={20} stroke={1.6} />
      </span>
      <strong>{t('agent.noConversations')}</strong>
      <button type="button" disabled={disabled} onClick={onStart}>
        {t('agent.newConversation')}
      </button>
    </div>
  )
}

function createSessionTitle(
  session: WorkspaceAgentConversationState,
  t: ReturnType<typeof useI18n>['t']
): string {
  const title = session.view.title.trim()
  if (title && title !== session.descriptor.agentName) return title
  return t('agent.untitledConversation', { number: session.ordinal })
}

function getMenuItems(menu: HTMLDivElement | null): HTMLElement[] {
  return menu
    ? Array.from(menu.querySelectorAll<HTMLElement>(
        '[role="menuitemradio"], [role="menuitem"]:not(:disabled)'
      ))
    : []
}

function focusMenuItem(
  menu: HTMLDivElement | null,
  requestedIndex: number
): void {
  const menuItems = getMenuItems(menu)
  if (menuItems.length === 0) return
  const index = requestedIndex < 0
    ? menuItems.length - 1
    : requestedIndex % menuItems.length
  menuItems[index]?.focus()
}

function formatRecentSessionTimestamp(
  timestamp: string,
  locale: string
): string {
  const date = new Date(timestamp)
  const now = new Date()
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  return new Intl.DateTimeFormat(locale, isToday
    ? { hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric' }
  ).format(date)
}
