import IconAlertCircle from '@tabler/icons-react/dist/esm/icons/IconAlertCircle.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconEdit from '@tabler/icons-react/dist/esm/icons/IconEdit.mjs'
import IconLoader2 from '@tabler/icons-react/dist/esm/icons/IconLoader2.mjs'
import IconPlugConnected from '@tabler/icons-react/dist/esm/icons/IconPlugConnected.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconServer from '@tabler/icons-react/dist/esm/icons/IconServer.mjs'
import IconShieldCheck from '@tabler/icons-react/dist/esm/icons/IconShieldCheck.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useState
} from 'react'
import type { JSX } from 'react'

import type {
  WorkspaceAgentConfiguredMcpServer,
  WorkspaceAgentMcpConnectionTestResult
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import type {
  ConfiguredMcpServerSettingsState
} from './configured-mcp-servers'
import { McpServerEditor } from './mcp-server-editor'

export interface AppMcpSettings {
  processes?: boolean
  configured: ConfiguredMcpServerSettingsState
}

type McpEditorState =
  | { kind: 'new' }
  | { kind: 'edit'; server: WorkspaceAgentConfiguredMcpServer }
  | null

type McpConnectionTestState =
  | { status: 'loading' }
  | { status: 'success'; result: WorkspaceAgentMcpConnectionTestResult }
  | { status: 'error'; message: string }

export function McpSettingsItem({ settings }: { settings?: AppMcpSettings }): JSX.Element {
  const { t } = useI18n()
  return settings?.processes === false
    ? <article className="appSettingsMcp appSettingsMcpUnavailable" data-settings-item="mcp-servers">
        <p>{t('settings.modelsTools')}</p>
      </article>
    : <ProcessMcpSettingsItem settings={settings} />
}

function ProcessMcpSettingsItem({
  settings
}: {
  settings?: AppMcpSettings
}): JSX.Element {
  const { t } = useI18n()
  const configured = settings?.configured
  const servers = configured?.servers ?? []
  const [editor, setEditor] = useState<McpEditorState>(null)
  const [pendingAction, setPendingAction] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null)
  const [connectionTests, setConnectionTests] = useState<
    Record<string, McpConnectionTestState>
  >({})
  const isBusy = pendingAction !== null
  const editingServer = editor?.kind === 'edit' ? editor.server : null

  return (
    <article className="appSettingsMcp" data-settings-item="mcp-servers">
      <header className="appSettingsMcpHeader">
        <span className="appSettingsItemIcon" aria-hidden="true">
          <IconServer size={17} stroke={1.65} />
        </span>
        <span className="appSettingsItemText">
          <strong>{t('settings.mcpServers')}</strong>
          <small>{t('settings.mcpServersDescription')}</small>
        </span>
        {settings ? (
          <span className="appSettingsMcpHeaderActions">
            <button
              type="button"
              data-add-configured-mcp
              aria-label={t('settings.mcpAddServer')}
              title={t('settings.mcpAddServer')}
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
              aria-label={t('settings.mcpRefresh')}
              title={t('settings.mcpRefresh')}
              disabled={
                configured?.status === 'loading' ||
                isBusy
              }
              onClick={configured?.refresh}
            >
              <IconRefresh size={15} stroke={1.75} aria-hidden="true" />
            </button>
          </span>
        ) : null}
      </header>

      <div className="appSettingsMcpBuiltIn" data-built-in-mcp="tylina">
        <span aria-hidden="true">
          <IconShieldCheck size={16} stroke={1.7} />
        </span>
        <span>
          <strong>{t('settings.mcpBuiltInName')}</strong>
          <small>{t('settings.mcpBuiltInDescription')}</small>
        </span>
        <em>{t('settings.mcpAlwaysOn')}</em>
      </div>

      {editor && configured ? (
        <McpServerEditor
          key={editingServer?.id ?? 'new'}
          server={editingServer}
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
            void configured.save(input).then((saved) => {
              setEditor(null)
              setConnectionTests((current) => {
                const next = { ...current }
                delete next[saved.id]
                return next
              })
            }).catch((error) => {
              setActionError(formatError(error))
            }).finally(() => setPendingAction(null))
          }}
        />
      ) : null}

      {configured?.status === 'loading' && servers.length === 0 ? (
        <McpLoadingState />
      ) : configured?.status === 'error' && servers.length === 0 ? (
        <McpErrorState
          message={configured.error}
          onRetry={configured.refresh}
        />
      ) : servers.length === 0 ? (
        <div className="appSettingsMcpEmpty">
          {t('settings.mcpNoAdditionalServers')}
        </div>
      ) : (
        <div className="appSettingsMcpList">
          {servers.map((server) => (
            <McpServerRow
              key={server.id}
              server={server}
              disabled={isBusy}
              confirmRemove={confirmRemoveId === server.id}
              connectionTest={connectionTests[server.id] ?? null}
              onToggle={() => {
                if (!configured || pendingAction) return
                setPendingAction(`toggle:${server.id}`)
                setActionError(null)
                void configured.save({
                  id: server.id,
                  name: server.name,
                  command: server.command,
                  args: [...server.args],
                  enabled: !server.enabled
                }).catch((error) => {
                  setActionError(formatError(error))
                }).finally(() => setPendingAction(null))
              }}
              onEdit={() => {
                setActionError(null)
                setConfirmRemoveId(null)
                setEditor({ kind: 'edit', server })
              }}
              onTest={() => {
                if (!configured || pendingAction) return
                setPendingAction(`test:${server.id}`)
                setConnectionTests((current) => ({
                  ...current,
                  [server.id]: { status: 'loading' }
                }))
                void configured.test(server.id).then((result) => {
                  setConnectionTests((current) => ({
                    ...current,
                    [server.id]: { status: 'success', result }
                  }))
                }).catch((error) => {
                  setConnectionTests((current) => ({
                    ...current,
                    [server.id]: {
                      status: 'error',
                      message: formatError(error)
                    }
                  }))
                }).finally(() => setPendingAction(null))
              }}
              onRequestRemove={() => {
                setActionError(null)
                setConfirmRemoveId(server.id)
              }}
              onCancelRemove={() => setConfirmRemoveId(null)}
              onConfirmRemove={() => {
                if (!configured || pendingAction) return
                setPendingAction(`remove:${server.id}`)
                void configured.remove(server.id).then(() => {
                  setConfirmRemoveId(null)
                  setConnectionTests((current) => {
                    const next = { ...current }
                    delete next[server.id]
                    return next
                  })
                }).catch((error) => {
                  setActionError(formatError(error))
                }).finally(() => setPendingAction(null))
              }}
            />
          ))}
        </div>
      )}

      {actionError ? (
        <div className="appSettingsMcpActionError" role="alert">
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
      ) : configured?.status === 'error' && servers.length > 0 ? (
        <div className="appSettingsMcpActionError" role="alert">
          <IconAlertCircle size={14} stroke={1.8} aria-hidden="true" />
          <span>{configured.error}</span>
          <button type="button" onClick={configured.refresh}>
            {t('common.retry')}
          </button>
        </div>
      ) : null}

      <footer>{t('settings.mcpSessionSnapshotHint')}</footer>
    </article>
  )
}

function McpServerRow({
  server,
  disabled,
  confirmRemove,
  connectionTest,
  onToggle,
  onEdit,
  onTest,
  onRequestRemove,
  onCancelRemove,
  onConfirmRemove
}: {
  server: WorkspaceAgentConfiguredMcpServer
  disabled: boolean
  confirmRemove: boolean
  connectionTest: McpConnectionTestState | null
  onToggle(): void
  onEdit(): void
  onTest(): void
  onRequestRemove(): void
  onCancelRemove(): void
  onConfirmRemove(): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div
      className="appSettingsMcpRow"
      data-configured-mcp-id={server.id}
      data-unavailable={!server.available ? 'true' : undefined}
    >
      <button
        type="button"
        className="appSettingsMcpToggle"
        data-toggle-configured-mcp={server.id}
        role="switch"
        aria-checked={server.enabled}
        aria-label={t('settings.mcpEnableForNewSessions')}
        disabled={disabled}
        onClick={onToggle}
      >
        <span />
      </button>
      <span className="appSettingsMcpRowText">
        <span>
          <strong>{server.name}</strong>
          <small>
            {!server.available
              ? t('settings.mcpExecutableMissing')
              : server.enabled
                ? t('settings.mcpEnabledForNewSessions')
                : t('settings.mcpDisabledForNewSessions')}
          </small>
        </span>
        <code>{formatLaunchHint(server)}</code>
      </span>
      <span className="appSettingsMcpRowActions">
        <button
          type="button"
          data-test-configured-mcp={server.id}
          title={t('settings.mcpTestConnection')}
          aria-label={t('settings.mcpTestConnection')}
          disabled={disabled || !server.available}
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
          data-edit-configured-mcp={server.id}
          title={t('common.edit')}
          aria-label={t('common.edit')}
          disabled={disabled}
          onClick={onEdit}
        >
          <IconEdit size={13} stroke={1.8} aria-hidden="true" />
        </button>
        <button
          type="button"
          data-remove-configured-mcp={server.id}
          title={t('common.remove')}
          aria-label={t('common.remove')}
          disabled={disabled}
          onClick={onRequestRemove}
        >
          <IconTrash size={13} stroke={1.8} aria-hidden="true" />
        </button>
      </span>

      {connectionTest ? (
        <McpConnectionTestStatus state={connectionTest} />
      ) : null}
      {confirmRemove ? (
        <div className="appSettingsMcpRemoveConfirmation" role="alert">
          <span>{t('settings.mcpRemoveConfirmation')}</span>
          <button type="button" disabled={disabled} onClick={onCancelRemove}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            data-confirm-remove-configured-mcp={server.id}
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

function McpConnectionTestStatus({
  state
}: {
  state: McpConnectionTestState
}): JSX.Element {
  const { t } = useI18n()
  if (state.status === 'loading') {
    return (
      <small className="appSettingsMcpConnectionStatus" data-status="loading">
        {t('settings.mcpTestingConnection')}
      </small>
    )
  }
  if (state.status === 'error') {
    return (
      <small className="appSettingsMcpConnectionStatus" data-status="error">
        {t('settings.mcpConnectionFailed', { message: state.message })}
      </small>
    )
  }
  return (
    <small className="appSettingsMcpConnectionStatus" data-status="success">
      <IconCheck size={11} stroke={2} aria-hidden="true" />
      {t('settings.mcpConnectionSucceeded', {
        name: state.result.serverName,
        count: state.result.toolCount
      })}
    </small>
  )
}

function McpLoadingState(): JSX.Element {
  const { t } = useI18n()
  return (
    <div className="appSettingsMcpState" role="status">
      <span aria-hidden="true" />
      {t('settings.mcpLoading')}
    </div>
  )
}

function McpErrorState({
  message,
  onRetry
}: {
  message: string | null
  onRetry(): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div className="appSettingsMcpState" role="alert">
      <IconAlertCircle size={16} stroke={1.7} aria-hidden="true" />
      <span>
        <strong>{t('settings.mcpLoadFailed')}</strong>
        <small>{message}</small>
      </span>
      <button type="button" onClick={onRetry}>{t('common.retry')}</button>
    </div>
  )
}

function formatLaunchHint(server: WorkspaceAgentConfiguredMcpServer): string {
  return [server.command, ...server.args.map((argument) =>
    [...argument].some((character) => character.trim().length === 0)
      ? JSON.stringify(argument)
      : argument
  )].join(' ')
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
