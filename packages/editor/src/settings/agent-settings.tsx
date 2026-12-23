import IconAlertCircle from '@tabler/icons-react/dist/esm/icons/IconAlertCircle.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconEdit from '@tabler/icons-react/dist/esm/icons/IconEdit.mjs'
import IconLoader2 from '@tabler/icons-react/dist/esm/icons/IconLoader2.mjs'
import IconPlugConnected from '@tabler/icons-react/dist/esm/icons/IconPlugConnected.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconRobot from '@tabler/icons-react/dist/esm/icons/IconRobot.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useMemo,
  useState
} from 'react'
import type { JSX } from 'react'

import type {
  WorkspaceAgentCatalogEntry,
  WorkspaceAgentConfiguredAgent,
  WorkspaceAgentConnectionTestResult
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import type {
  WorkspaceAgentCatalogState
} from '../workspace-agent/agent-catalog'
import { AgentConnectionEditor } from './agent-connection-editor'
import { ModelConnectionSettings } from './model-connections'
import type {
  ConfiguredAgentSettingsState
} from './configured-agents'

export interface AppAgentSettings {
  modelConnections?: import('@tylina/editor-host/agent-models').AgentModelConnectionsApi
  agentProcesses?: boolean
  state: WorkspaceAgentCatalogState
  configured: ConfiguredAgentSettingsState
  preferredAgentId: string | null
  defaultAgentId: string | null
  onRefresh(): void
  onSelect(agentId: string): void
}

interface AgentSettingsRow {
  id: string
  name: string
  source: WorkspaceAgentCatalogEntry['source']
  description: string | null
  launchHint: string | null
  available: boolean
  configured: WorkspaceAgentConfiguredAgent | null
}

type AgentEditorState =
  | { kind: 'new' }
  | { kind: 'edit'; agent: WorkspaceAgentConfiguredAgent }
  | null

type AgentConnectionTestState =
  | { status: 'loading' }
  | { status: 'success'; result: WorkspaceAgentConnectionTestResult }
  | { status: 'error'; message: string }

export function AgentSettingsItem({ settings }: { settings?: AppAgentSettings }): JSX.Element {
  if (!settings?.modelConnections) return <ProcessAgentSettingsItem settings={settings} />
  const modelSettings = <ModelConnectionSettings api={settings.modelConnections} defaultId={settings.defaultAgentId}
    onSelect={settings.onSelect} native={settings.agentProcesses === true} />
  if (!settings.agentProcesses) return modelSettings
  return <>{modelSettings}<ProcessAgentSettingsItem settings={settings} /></>
}

function ProcessAgentSettingsItem({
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
  const configured = settings?.configured
  const rows = useMemo(
    () => createAgentSettingsRows(
      state.catalog?.agents.filter(entry => entry.kind !== 'model') ?? [],
      configured?.agents ?? []
    ),
    [configured?.agents, state.catalog?.agents]
  )
  const [editor, setEditor] = useState<AgentEditorState>(null)
  const [pendingAction, setPendingAction] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null)
  const [connectionTests, setConnectionTests] = useState<
    Record<string, AgentConnectionTestState>
  >({})
  const preferredUnavailable = Boolean(
    state.catalog &&
    settings?.preferredAgentId &&
    settings.preferredAgentId !== settings.defaultAgentId
  )
  const availableCount = rows.filter((row) => row.available).length
  const isBusy = pendingAction !== null
  const editingAgent = editor?.kind === 'edit' ? editor.agent : null
  const configurationLoadError =
    configured?.status === 'error' ? configured.error : null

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
          <span className="appSettingsAgentHeaderActions">
            <button
              type="button"
              className="appSettingsAgentAdd"
              data-add-configured-agent
              aria-label={t('settings.agentAddConnection')}
              title={t('settings.agentAddConnection')}
              disabled={isBusy || editor !== null}
              onClick={() => {
                setActionError(null)
                setEditor({ kind: 'new' })
              }}
            >
              <IconPlus size={15} stroke={1.8} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="appSettingsAgentRefresh"
              aria-label={t('settings.agentRefresh')}
              title={t('settings.agentRefresh')}
              disabled={
                state.status === 'loading' ||
                configured?.status === 'loading' ||
                isBusy
              }
              onClick={settings.onRefresh}
            >
              <IconRefresh size={15} stroke={1.75} aria-hidden="true" />
            </button>
          </span>
        ) : null}
      </header>

      {editor && configured ? (
        <AgentConnectionEditor
          key={editingAgent?.id ?? 'new'}
          agent={editingAgent}
          isSaving={pendingAction === 'save'}
          error={actionError}
          onCancel={() => {
            setActionError(null)
            setEditor(null)
          }}
          onSave={(input) => {
            if (pendingAction) return
            setPendingAction('save')
            setActionError(null)
            void configured.save(input).then(() => {
              setEditor(null)
            }).catch((error) => {
              setActionError(formatError(error))
            }).finally(() => setPendingAction(null))
          }}
        />
      ) : null}

      {rows.length > 0 ? (
        <div
          className="appSettingsAgentList"
          role="radiogroup"
          aria-label={t('settings.agentDefault')}
        >
          {rows.map((row) => (
            <AgentSettingsChoice
              key={row.id}
              row={row}
              isDefault={row.id === settings?.defaultAgentId}
              disabled={isBusy}
              confirmRemove={confirmRemoveId === row.id}
              connectionTest={connectionTests[row.id] ?? null}
              onSelect={() => settings?.onSelect(row.id)}
              onEdit={() => {
                if (!row.configured) return
                setActionError(null)
                setConfirmRemoveId(null)
                setEditor({ kind: 'edit', agent: row.configured })
              }}
              onTest={() => {
                if (!configured || pendingAction) return
                setPendingAction(`test:${row.id}`)
                setConnectionTests((current) => ({
                  ...current,
                  [row.id]: { status: 'loading' }
                }))
                void configured.test(row.id).then((result) => {
                  setConnectionTests((current) => ({
                    ...current,
                    [row.id]: { status: 'success', result }
                  }))
                }).catch((error) => {
                  setConnectionTests((current) => ({
                    ...current,
                    [row.id]: {
                      status: 'error',
                      message: formatError(error)
                    }
                  }))
                }).finally(() => setPendingAction(null))
              }}
              onRequestRemove={() => {
                setConfirmRemoveId(row.id)
                setActionError(null)
              }}
              onCancelRemove={() => setConfirmRemoveId(null)}
              onConfirmRemove={() => {
                if (!configured || pendingAction) return
                setPendingAction(`remove:${row.id}`)
                void configured.remove(row.id).then(() => {
                  setConfirmRemoveId(null)
                  setConnectionTests((current) => {
                    const next = { ...current }
                    delete next[row.id]
                    return next
                  })
                }).catch((error) => {
                  setActionError(formatError(error))
                }).finally(() => setPendingAction(null))
              }}
            />
          ))}
        </div>
      ) : (
        <AgentSettingsState
          status={state.status}
          configuredStatus={configured?.status}
          error={state.error ?? configured?.error ?? null}
          canRefresh={Boolean(settings)}
          onRefresh={settings?.onRefresh}
        />
      )}

      {actionError && !editor ? (
        <div className="appSettingsAgentActionError" role="alert">
          <IconAlertCircle size={14} stroke={1.8} aria-hidden="true" />
          <span>{actionError}</span>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={() => setActionError(null)}
          >
            <IconX size={13} stroke={1.8} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {!actionError && configurationLoadError && rows.length > 0 ? (
        <div className="appSettingsAgentActionError" role="alert">
          <IconAlertCircle size={14} stroke={1.8} aria-hidden="true" />
          <span>{configurationLoadError}</span>
          <button
            type="button"
            className="appSettingsAgentActionRetry"
            onClick={settings?.onRefresh}
          >
            {t('common.retry')}
          </button>
        </div>
      ) : null}

      <footer className="appSettingsAgentFooter">
        <span>
          {rows.length > 0
            ? t('settings.agentAvailableCount', { count: availableCount })
            : t('settings.agentDiscoveryNote')}
        </span>
        {(state.status === 'loading' || configured?.status === 'loading') &&
        rows.length > 0 ? (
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

function AgentSettingsChoice({
  row,
  isDefault,
  disabled,
  confirmRemove,
  connectionTest,
  onSelect,
  onEdit,
  onTest,
  onRequestRemove,
  onCancelRemove,
  onConfirmRemove
}: {
  row: AgentSettingsRow
  isDefault: boolean
  disabled: boolean
  confirmRemove: boolean
  connectionTest: AgentConnectionTestState | null
  onSelect(): void
  onEdit(): void
  onTest(): void
  onRequestRemove(): void
  onCancelRemove(): void
  onConfirmRemove(): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div
      className="appSettingsAgentChoice"
      data-configured-agent-id={row.configured ? row.id : undefined}
      data-unavailable={!row.available ? 'true' : undefined}
    >
      <button
        type="button"
        className="appSettingsAgentChoiceMain"
        data-agent-id={row.available ? row.id : undefined}
        role="radio"
        aria-checked={isDefault}
        disabled={disabled || !row.available}
        onClick={onSelect}
      >
        <span
          className="appSettingsAgentChoiceIcon"
          aria-hidden="true"
        >
          <IconSparkles size={15} stroke={1.7} />
        </span>
        <span className="appSettingsAgentChoiceText">
          <span>
            <strong>{row.name}</strong>
            <small>{t(sourceTranslationKey(row.source))}</small>
          </span>
          {row.launchHint ? <code>{row.launchHint}</code> : null}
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
          ) : !row.available ? (
            <>
              <IconAlertCircle size={12} stroke={1.8} aria-hidden="true" />
              {t('settings.agentExecutableMissing')}
            </>
          ) : null}
        </span>
      </button>

      {row.configured ? (
        <div className="appSettingsAgentChoiceActions">
          <button
            type="button"
            data-test-configured-agent={row.id}
            title={t('settings.agentTestConnection')}
            aria-label={t('settings.agentTestConnection')}
            disabled={disabled || !row.available}
            onClick={onTest}
          >
            {connectionTest?.status === 'loading' ? (
              <IconLoader2 size={13} stroke={1.8} aria-hidden="true" />
            ) : (
              <IconPlugConnected size={13} stroke={1.8} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            data-edit-configured-agent={row.id}
            title={t('common.edit')}
            aria-label={t('common.edit')}
            disabled={disabled}
            onClick={onEdit}
          >
            <IconEdit size={13} stroke={1.8} aria-hidden="true" />
          </button>
          <button
            type="button"
            data-remove-configured-agent={row.id}
            title={t('common.remove')}
            aria-label={t('common.remove')}
            disabled={disabled}
            onClick={onRequestRemove}
          >
            <IconTrash size={13} stroke={1.8} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {connectionTest ? (
        <AgentConnectionTestStatus state={connectionTest} />
      ) : null}

      {confirmRemove ? (
        <div className="appSettingsAgentRemoveConfirmation" role="alert">
          <span>{t('settings.agentRemoveConfirmation')}</span>
          <button type="button" disabled={disabled} onClick={onCancelRemove}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            data-confirm-remove-configured-agent={row.id}
            disabled={disabled}
            onClick={onConfirmRemove}
          >
            {t('common.remove')}
          </button>
        </div>
      ) : null}
    </div>
  )
}

function AgentConnectionTestStatus({
  state
}: {
  state: AgentConnectionTestState
}): JSX.Element {
  const { t } = useI18n()
  if (state.status === 'loading') {
    return (
      <small className="appSettingsAgentConnectionStatus" data-status="loading">
        {t('settings.agentTestingConnection')}
      </small>
    )
  }
  if (state.status === 'error') {
    return (
      <small className="appSettingsAgentConnectionStatus" data-status="error">
        {t('settings.agentConnectionFailed', { message: state.message })}
      </small>
    )
  }
  return (
    <small className="appSettingsAgentConnectionStatus" data-status="success">
      <IconCheck size={11} stroke={2} aria-hidden="true" />
      {t('settings.agentConnectionSucceeded', {
        name: state.result.agentName,
        version: state.result.protocolVersion
      })}
      {state.result.authenticationRequired
        ? ` · ${t('settings.agentAuthenticationRequired')}`
        : ''}
    </small>
  )
}

function AgentSettingsState({
  status,
  configuredStatus,
  error,
  canRefresh,
  onRefresh
}: {
  status: WorkspaceAgentCatalogState['status']
  configuredStatus?: ConfiguredAgentSettingsState['status']
  error: string | null
  canRefresh: boolean
  onRefresh?(): void
}): JSX.Element {
  const { t } = useI18n()
  if (status === 'loading' || configuredStatus === 'loading') {
    return (
      <div className="appSettingsAgentState" role="status">
        <span aria-hidden="true" />
        {t('settings.agentRefreshing')}
      </div>
    )
  }
  if (status === 'error' || configuredStatus === 'error') {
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

function createAgentSettingsRows(
  catalog: WorkspaceAgentCatalogEntry[],
  configured: WorkspaceAgentConfiguredAgent[]
): AgentSettingsRow[] {
  const configuredById = new Map(
    configured.map((agent) => [agent.id, agent])
  )
  const rows = catalog.map((agent): AgentSettingsRow => ({
    ...agent,
    available: true,
    configured: configuredById.get(agent.id) ?? null
  }))
  const catalogIds = new Set(catalog.map((agent) => agent.id))
  for (const agent of configured) {
    if (catalogIds.has(agent.id)) continue
    rows.push({
      id: agent.id,
      name: agent.name,
      source: 'configured',
      description: null,
      launchHint: formatConfiguredLaunchHint(agent),
      available: agent.available,
      configured: agent
    })
  }
  return rows
}

function formatConfiguredLaunchHint(
  agent: WorkspaceAgentConfiguredAgent
): string {
  return [agent.command, ...agent.args.map((argument) =>
    [...argument].some((character) => character.trim().length === 0)
      ? JSON.stringify(argument)
      : argument
  )].join(' ')
}

function sourceTranslationKey(
  source: WorkspaceAgentCatalogEntry['source']
): 'settings.agentBundled' |
  'settings.agentDetected' |
  'settings.agentConfigured' {
  if (source === 'bundled') return 'settings.agentBundled'
  if (source === 'detected') return 'settings.agentDetected'
  return 'settings.agentConfigured'
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
