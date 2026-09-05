import IconAlertCircle from '@tabler/icons-react/dist/esm/icons/IconAlertCircle.mjs'
import IconMessagePlus from '@tabler/icons-react/dist/esm/icons/IconMessagePlus.mjs'
import IconPlugConnectedX from '@tabler/icons-react/dist/esm/icons/IconPlugConnectedX.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconShieldCheck from '@tabler/icons-react/dist/esm/icons/IconShieldCheck.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import type { JSX } from 'react'

import type {
  WorkspaceAgentSessionDescriptor
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'

export function WorkspaceAgentLoading({
  label
}: {
  label: string
}): JSX.Element {
  return (
    <div className="workspaceAgentLoading">
      <IconSparkles size={16} stroke={1.7} aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

export function WorkspaceAgentAuthentication({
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
      <strong>{t('agent.authTitle', { agent: descriptor.agentName })}</strong>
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

export function WorkspaceAgentError({
  message,
  retryLabel,
  onRetry
}: {
  message: string
  retryLabel?: string
  onRetry?(): void
}): JSX.Element {
  return (
    <div className="workspaceAgentError" role="alert">
      <IconAlertCircle size={15} stroke={1.8} aria-hidden="true" />
      <span>{message}</span>
      {onRetry ? (
        <button type="button" data-agent-prompt-retry onClick={onRetry}>
          <IconRefresh size={13} stroke={1.8} aria-hidden="true" />
          <span>{retryLabel}</span>
        </button>
      ) : null}
    </div>
  )
}

export function WorkspaceAgentDisconnected({
  message,
  reconnectable,
  disabled,
  onReconnect,
  onNewConversation
}: {
  message: string
  reconnectable: boolean
  disabled: boolean
  onReconnect(): void
  onNewConversation(): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <section className="workspaceAgentDisconnected" role="alert">
      <IconPlugConnectedX size={17} stroke={1.65} aria-hidden="true" />
      <div className="workspaceAgentDisconnectedBody">
        <strong>{t('agent.disconnectedTitle')}</strong>
        <p>
          {t(reconnectable
            ? 'agent.disconnectedRecoverable'
            : 'agent.disconnectedUnavailable')}
        </p>
        <small>{message}</small>
      </div>
      <div className="workspaceAgentDisconnectedActions">
        {reconnectable ? (
          <button
            type="button"
            data-agent-reconnect
            disabled={disabled}
            onClick={onReconnect}
          >
            <IconRefresh size={14} stroke={1.75} aria-hidden="true" />
            <span>{t('agent.reconnect')}</span>
          </button>
        ) : null}
        <button
          type="button"
          data-agent-new-after-disconnect
          disabled={disabled}
          onClick={onNewConversation}
        >
          <IconMessagePlus size={14} stroke={1.7} aria-hidden="true" />
          <span>{t('agent.newConversation')}</span>
        </button>
      </div>
    </section>
  )
}
