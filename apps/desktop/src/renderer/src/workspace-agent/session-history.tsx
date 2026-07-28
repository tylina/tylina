import {
  IconArrowLeft,
  IconChevronRight,
  IconHistory,
  IconLoader2,
  IconRefresh,
  IconSearch
} from '@tabler/icons-react'
import {
  useMemo,
  useRef,
  useState
} from 'react'
import type { JSX, KeyboardEvent as ReactKeyboardEvent } from 'react'

import { useI18n } from '../app/locale'
import type {
  WorkspaceAgentSessionHistoryState
} from './session-controller'

export function WorkspaceAgentSessionHistory({
  history,
  sourceSessionId,
  isRestoring,
  onBack,
  onRefresh,
  onLoadMore,
  onSelectOpen,
  onRestore,
  onRequestClose
}: {
  history: WorkspaceAgentSessionHistoryState
  sourceSessionId: string
  isRestoring: boolean
  onBack(): void
  onRefresh(): void
  onLoadMore(cursor: string): void
  onSelectOpen(sessionId: string): void
  onRestore(agentSessionId: string): Promise<boolean>
  onRequestClose(): void
}): JSX.Element {
  const { locale, t } = useI18n()
  const [query, setQuery] = useState('')
  const [restoringAgentSessionId, setRestoringAgentSessionId] =
    useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const isCurrentHistory = history.sourceSessionId === sourceSessionId
  const sessions = isCurrentHistory ? history.sessions : []
  const normalizedQuery = query.trim().toLocaleLowerCase(locale)
  const filteredSessions = useMemo(
    () => sessions.filter((session) =>
      !normalizedQuery ||
      (session.title ?? t('agent.untitledPastConversation'))
        .toLocaleLowerCase(locale)
        .includes(normalizedQuery)
    ),
    [locale, normalizedQuery, sessions, t]
  )
  const isInitialLoading =
    (!isCurrentHistory || history.status === 'loading') &&
    sessions.length === 0

  return (
    <div className="workspaceAgentSessionHistory">
      <header>
        <button
          type="button"
          aria-label={t('common.back')}
          title={t('common.back')}
          onClick={onBack}
        >
          <IconArrowLeft size={14} stroke={1.8} aria-hidden="true" />
        </button>
        <span>
          <strong>{t('agent.previousConversations')}</strong>
          <small>{t('agent.previousConversationsHint')}</small>
        </span>
        <button
          type="button"
          aria-label={t('common.refresh')}
          title={t('common.refresh')}
          disabled={history.status === 'loading' || isRestoring}
          onClick={onRefresh}
        >
          <IconRefresh size={14} stroke={1.8} aria-hidden="true" />
        </button>
      </header>

      <label className="workspaceAgentSessionHistorySearch">
        <IconSearch size={14} stroke={1.7} aria-hidden="true" />
        <input
          ref={inputRef}
          autoFocus
          type="search"
          value={query}
          placeholder={t('agent.searchConversations')}
          aria-label={t('agent.searchConversations')}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleSearchKeyDown}
        />
      </label>

      {isCurrentHistory &&
      history.status === 'ready' &&
      history.canRestore &&
      !history.restoresHistory ? (
        <p className="workspaceAgentSessionHistoryNote">
          {t('agent.resumeWithoutHistoryHint')}
        </p>
      ) : null}

      <div
        className="workspaceAgentSessionHistoryList"
        aria-busy={history.status === 'loading'}
      >
        {isInitialLoading ? (
          Array.from({ length: 3 }, (_value, index) => (
            <div
              key={index}
              className="workspaceAgentSessionHistorySkeleton"
              aria-hidden="true"
            >
              <span />
              <span />
            </div>
          ))
        ) : null}

        {!isInitialLoading && history.error ? (
          <div className="workspaceAgentSessionHistoryError" role="status">
            <p>{history.error}</p>
            <button type="button" onClick={onRefresh}>
              {t('common.retry')}
            </button>
          </div>
        ) : null}

        {!isInitialLoading &&
        !history.error &&
        sessions.length === 0 ? (
          <div className="workspaceAgentSessionHistoryEmpty">
            <IconHistory size={20} stroke={1.5} aria-hidden="true" />
            <p>{t('agent.noPreviousConversations')}</p>
          </div>
        ) : null}

        {!isInitialLoading &&
        !history.error &&
        sessions.length > 0 &&
        filteredSessions.length === 0 ? (
          <div className="workspaceAgentSessionHistoryEmpty">
            <IconSearch size={19} stroke={1.5} aria-hidden="true" />
            <p>{t('agent.noConversationMatches')}</p>
          </div>
        ) : null}

        {filteredSessions.map((session) => {
          const isOpen = session.localSessionId !== null
          const disabled = isRestoring || (!isOpen && !history.canRestore)
          return (
            <button
              key={session.agentSessionId}
              type="button"
              className="workspaceAgentSessionHistoryRow"
              disabled={disabled}
              data-open={isOpen ? 'true' : undefined}
              onClick={() => {
                if (session.localSessionId) {
                  onSelectOpen(session.localSessionId)
                  onRequestClose()
                  return
                }
                setRestoringAgentSessionId(session.agentSessionId)
                void onRestore(session.agentSessionId)
                  .then((restored) => {
                    if (restored) onRequestClose()
                  })
                  .finally(() => setRestoringAgentSessionId(null))
              }}
            >
              <span className="workspaceAgentSessionHistoryIcon">
                {restoringAgentSessionId === session.agentSessionId ? (
                  <IconLoader2 size={14} stroke={1.8} aria-hidden="true" />
                ) : (
                  <IconHistory size={14} stroke={1.7} aria-hidden="true" />
                )}
              </span>
              <span className="workspaceAgentSessionHistoryText">
                <strong>
                  {session.title ?? t('agent.untitledPastConversation')}
                </strong>
                <small>
                  {session.updatedAt
                    ? formatSessionTimestamp(session.updatedAt, locale)
                    : t('agent.unknownSessionDate')}
                </small>
              </span>
              {isOpen ? (
                <small className="workspaceAgentSessionHistoryOpen">
                  {t('agent.conversationOpen')}
                </small>
              ) : (
                <IconChevronRight
                  size={13}
                  stroke={1.7}
                  aria-hidden="true"
                />
              )}
            </button>
          )
        })}

        {isCurrentHistory &&
        history.nextCursor &&
        !normalizedQuery &&
        !history.error ? (
          <button
            type="button"
            className="workspaceAgentSessionHistoryMore"
            disabled={history.status === 'loading' || isRestoring}
            onClick={() => onLoadMore(history.nextCursor as string)}
          >
            {history.status === 'loading'
              ? <IconLoader2 size={13} stroke={1.8} aria-hidden="true" />
              : null}
            {t('agent.loadMoreConversations')}
          </button>
        ) : null}
      </div>
    </div>
  )

  function handleSearchKeyDown(
    event: ReactKeyboardEvent<HTMLInputElement>
  ): void {
    if (event.key !== 'ArrowDown') return
    const first = event.currentTarget
      .closest('.workspaceAgentSessionHistory')
      ?.querySelector<HTMLButtonElement>(
        '.workspaceAgentSessionHistoryRow:not(:disabled)'
      )
    if (!first) return
    event.preventDefault()
    first.focus()
  }
}

function formatSessionTimestamp(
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
    : date.getFullYear() === now.getFullYear()
      ? { month: 'short', day: 'numeric' }
      : { year: 'numeric', month: 'short', day: 'numeric' }
  ).format(date)
}
