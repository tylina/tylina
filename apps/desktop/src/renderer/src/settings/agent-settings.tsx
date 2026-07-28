import {
  IconAlertCircle,
  IconCheck,
  IconRefresh,
  IconRobot,
  IconSparkles
} from '@tabler/icons-react'
import type { JSX } from 'react'

import { useI18n } from '../app/locale'
import type {
  WorkspaceAgentCatalogState
} from '../workspace-agent/agent-catalog'

export interface AppAgentSettings {
  state: WorkspaceAgentCatalogState
  preferredAgentId: string | null
  defaultAgentId: string | null
  onRefresh(): void
  onSelect(agentId: string): void
}

export function AgentSettingsItem({
  settings
}: {
  settings?: AppAgentSettings
}): JSX.Element {
  const { t } = useI18n()
  const state = settings?.state ?? {
    status: 'idle' as const,
    catalog: null,
    error: null,
    refresh: () => undefined
  }
  const agents = state.catalog?.agents ?? []
  const preferredUnavailable = Boolean(
    state.catalog &&
    settings?.preferredAgentId &&
    settings.preferredAgentId !== settings.defaultAgentId
  )

  return (
    <article
      className="appSettingsAgentItem"
      data-settings-item="agent-summary"
    >
      <header className="appSettingsAgentHeader">
        <span className="appSettingsItemIcon" aria-hidden="true">
          <IconRobot size={17} stroke={1.65} />
        </span>
        <span className="appSettingsItemText">
          <strong>{t('settings.agentTitle')}</strong>
          <small>{t('settings.agentDescription')}</small>
        </span>
        {settings ? (
          <button
            type="button"
            className="appSettingsAgentRefresh"
            aria-label={t('settings.agentRefresh')}
            title={t('settings.agentRefresh')}
            disabled={state.status === 'loading'}
            onClick={settings.onRefresh}
          >
            <IconRefresh
              size={15}
              stroke={1.75}
              aria-hidden="true"
            />
          </button>
        ) : null}
      </header>

      {agents.length > 0 ? (
        <div
          className="appSettingsAgentList"
          role="radiogroup"
          aria-label={t('settings.agentDefault')}
        >
          {agents.map((agent) => {
            const isDefault = agent.id === settings?.defaultAgentId
            return (
              <button
                key={agent.id}
                type="button"
                className="appSettingsAgentChoice"
                role="radio"
                aria-checked={isDefault}
                data-agent-id={agent.id}
                onClick={() => settings?.onSelect(agent.id)}
              >
                <span
                  className="appSettingsAgentChoiceIcon"
                  aria-hidden="true"
                >
                  <IconSparkles size={15} stroke={1.7} />
                </span>
                <span className="appSettingsAgentChoiceText">
                  <span>
                    <strong>{agent.name}</strong>
                    <small>
                      {t(agent.source === 'bundled'
                        ? 'settings.agentBundled'
                        : 'settings.agentDetected')}
                    </small>
                  </span>
                  {agent.launchHint ? <code>{agent.launchHint}</code> : null}
                </span>
                <span
                  className="appSettingsAgentChoiceState"
                  data-selected={isDefault ? 'true' : undefined}
                >
                  {isDefault ? (
                    <>
                      <IconCheck size={12} stroke={2} aria-hidden="true" />
                      {t('settings.agentDefault')}
                    </>
                  ) : null}
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <AgentSettingsState
          status={state.status}
          error={state.error}
          canRefresh={Boolean(settings)}
          onRefresh={settings?.onRefresh}
        />
      )}

      <footer className="appSettingsAgentFooter">
        <span>
          {agents.length > 0
            ? t('settings.agentAvailableCount', { count: agents.length })
            : t('settings.agentDiscoveryNote')}
        </span>
        {state.status === 'loading' && agents.length > 0 ? (
          <small>{t('settings.agentRefreshing')}</small>
        ) : null}
        {preferredUnavailable ? (
          <small className="appSettingsAgentPreferenceWarning">
            <IconAlertCircle size={12} stroke={1.8} aria-hidden="true" />
            {t('settings.agentPreferredUnavailable')}
          </small>
        ) : null}
      </footer>
    </article>
  )
}

function AgentSettingsState({
  status,
  error,
  canRefresh,
  onRefresh
}: {
  status: WorkspaceAgentCatalogState['status']
  error: string | null
  canRefresh: boolean
  onRefresh?(): void
}): JSX.Element {
  const { t } = useI18n()
  if (status === 'loading') {
    return (
      <div className="appSettingsAgentState" role="status">
        <span aria-hidden="true" />
        {t('settings.agentRefreshing')}
      </div>
    )
  }
  if (status === 'error') {
    return (
      <div className="appSettingsAgentState" role="alert">
        <IconAlertCircle size={16} stroke={1.7} aria-hidden="true" />
        <span>
          <strong>{t('settings.agentLoadFailed')}</strong>
          <small>{error}</small>
        </span>
        {canRefresh ? (
          <button type="button" onClick={onRefresh}>
            {t('settings.agentRetry')}
          </button>
        ) : null}
      </div>
    )
  }
  return (
    <div className="appSettingsAgentState">
      <IconAlertCircle size={16} stroke={1.7} aria-hidden="true" />
      {t('settings.agentUnavailable')}
    </div>
  )
}
