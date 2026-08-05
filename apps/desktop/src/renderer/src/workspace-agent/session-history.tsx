import IconArrowLeft from '@tabler/icons-react/dist/esm/icons/IconArrowLeft.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import IconHistory from '@tabler/icons-react/dist/esm/icons/IconHistory.mjs'
import IconLoader2 from '@tabler/icons-react/dist/esm/icons/IconLoader2.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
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
  agentName,
  isRestoring,
  onBack,
  onRefresh,
  onLoadMore,
  onSelectOpen,
  onRestore,
  onDelete,
  onRequestClose
}: {
  history: WorkspaceAgentSessionHistoryState
  sourceSessionId: string
  agentName: string
  isRestoring: boolean
  onBack(): void
  onRefresh(): void
  onLoadMore(cursor: string): void
  onSelectOpen(sessionId: string): void
  onRestore(agentSessionId: string): Promise<boolean>
  onDelete(agentSessionId: string): Promise<boolean>
  onRequestClose(): void
}): JSX.Element {
  const { locale, t } = useI18n()
  const [query, setQuery] = useState('')
  const [restoringAgentSessionId, setRestoringAgentSessionId] =
    useState<string | null>(null)
  const [confirmingDeleteId, setConfirmingDeleteId] =
    useState<string | null>(null)
  const [deletingAgentSessionId, setDeletingAgentSessionId] =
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
          <strong>{t('agent.previousConversationsFor', { agent: agentName })}</strong>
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
          const title =
            session.title ?? t('agent.untitledPastConversation')
          const isDeleting =
            deletingAgentSessionId === session.agentSessionId
          const isConfirming =
            confirmingDeleteId === session.agentSessionId
          const disabled =
            isRestoring ||
            deletingAgentSessionId !== null ||
            isConfirming ||
            (!isOpen && !history.canRestore)
          return (
            <div
              key={session.agentSessionId}
              className="workspaceAgentSessionHistoryRowFrame"
              data-confirming-delete={isConfirming ? 'true' : undefined}
            >
              <button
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
                  <strong>{title}</strong>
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
              {history.canDelete && !isOpen ? (
                <span className="workspaceAgentSessionHistoryDeleteActions">
                  {isConfirming ? (
                    <>
                      <button
                        type="button"
                        data-danger="true"
                        aria-label={t('agent.confirmDeleteConversation', {
                          title
                        })}
                        title={t('agent.confirmDeleteConversation', { title })}
                        disabled={isDeleting}
                        onClick={() => {
                          setDeletingAgentSessionId(session.agentSessionId)
                          void onDelete(session.agentSessionId)
                            .finally(() => {
                              setDeletingAgentSessionId(null)
                              setConfirmingDeleteId(null)
                            })
                        }}
                      >
                        {isDeleting ? (
                          <IconLoader2
                            size={13}
                            stroke={1.8}
                            aria-hidden="true"
                          />
                        ) : (
                          <IconCheck
                            size={13}
                            stroke={1.9}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={t('common.cancel')}
                        title={t('common.cancel')}
                        disabled={isDeleting}
                        onClick={() => setConfirmingDeleteId(null)}
                      >
                        <IconX size={13} stroke={1.8} aria-hidden="true" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      aria-label={t('agent.deleteConversation', { title })}
                      title={t('agent.deleteConversation', { title })}
                      disabled={isRestoring || deletingAgentSessionId !== null}
                      onClick={() => setConfirmingDeleteId(
                        session.agentSessionId
                      )}
                    >
                      <IconTrash size={13} stroke={1.8} aria-hidden="true" />
                    </button>
                  )}
                </span>
              ) : null}
            </div>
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
