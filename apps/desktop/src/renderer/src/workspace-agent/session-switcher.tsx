import {
  IconChevronDown,
  IconPlus,
  IconSparkles,
  IconX
} from '@tabler/icons-react'
import {
  useEffect,
  useRef,
  useState
} from 'react'
import type { JSX } from 'react'

import { createWorkspacePathBasename } from '../../../shared/workspace-path'
import { useI18n } from '../app/locale'
import type {
  WorkspaceAgentConversationState
} from './session-state'

export function WorkspaceAgentSessionSwitcher({
  sessions,
  activeSessionId,
  isStarting,
  onSelect,
  onClose,
  onNewConversation
}: {
  sessions: WorkspaceAgentConversationState[]
  activeSessionId: string | null
  isStarting: boolean
  onSelect(sessionId: string): void
  onClose(sessionId: string): void
  onNewConversation(): void
}): JSX.Element {
  const { t } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const frameRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const activeSession = sessions.find(
    (session) => session.descriptor.id === activeSessionId
  ) ?? null
  const activeTitle = activeSession
    ? createSessionTitle(activeSession, t)
    : t('agent.title')

  useEffect(() => {
    if (!isOpen) return
    const handlePointerDown = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        !frameRef.current?.contains(event.target)
      ) {
        setIsOpen(false)
      }
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => document.removeEventListener(
      'pointerdown',
      handlePointerDown,
      true
    )
  }, [isOpen])

  return (
    <div
      ref={frameRef}
      className="workspaceAgentSessionSwitcher"
      data-agent-session-switcher
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !isOpen) return
        event.preventDefault()
        setIsOpen(false)
        triggerRef.current?.focus()
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="workspaceAgentIdentity"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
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
                    createWorkspacePathBasename(activeSession.view.cwd) ||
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

      {isOpen ? (
        <div
          ref={menuRef}
          className="workspaceAgentSessionMenu"
          role="menu"
          onKeyDown={(event) => {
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
                      setIsOpen(false)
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
                            createWorkspacePathBasename(session.view.cwd) ||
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
              setIsOpen(false)
            }}
          >
            <IconPlus size={14} stroke={1.8} aria-hidden="true" />
            {t('agent.newConversation')}
          </button>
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
