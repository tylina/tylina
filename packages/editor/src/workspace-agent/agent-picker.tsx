import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconExternalLink from '@tabler/icons-react/dist/esm/icons/IconExternalLink.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconRobot from '@tabler/icons-react/dist/esm/icons/IconRobot.mjs'
import IconSettings from '@tabler/icons-react/dist/esm/icons/IconSettings.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useEffect,
  useLayoutEffect,
  useRef
} from 'react'
import type { JSX } from 'react'

import type {
  WorkspaceAgentCatalogEntry
} from '@tylina/editor-host/workspace-agent'
import { HELP_EXTERNAL_URLS } from '@tylina/editor-host/help-documents'
import { useI18n } from '../app/locale'
import type {
  WorkspaceAgentCatalogState
} from './agent-catalog'

export function WorkspaceAgentPicker({
  state,
  defaultAgentId,
  isStarting,
  onRefresh,
  onSelect,
  onManageConnections,
  modelConnections = false,
  nativeModelConnections = false,
  onClose
}: {
  state: WorkspaceAgentCatalogState
  defaultAgentId: string | null
  isStarting: boolean
  onRefresh(): void
  onSelect(agentId: string): void
  onManageConnections?(): void
  modelConnections?: boolean
  nativeModelConnections?: boolean
  onClose(): void
}): JSX.Element {
  const { t } = useI18n()
  const frameRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const agents = state.catalog?.agents ?? []
  // Desktop supports Pi independently of the installed ACP processes. Keep
  // actual model connections and the setup action before external Agents;
  // the setup action is not a synthetic session ID or an inference request.
  const nativeModels = nativeModelConnections ? agents.filter((agent) => agent.kind === 'model') : []
  const otherAgents = nativeModelConnections ? agents.filter((agent) => agent.kind !== 'model') : agents
  const showPiSetup = nativeModelConnections && Boolean(onManageConnections)

  useLayoutEffect(() => {
    const defaultButton = defaultAgentId
      ? getAgentButtons(frameRef.current).find(
          (button) => button.dataset.agentId === defaultAgentId
        )
      : null
    ;(defaultButton ?? getAgentButtons(frameRef.current)[0] ??
      closeRef.current)?.focus()
  }, [defaultAgentId, agents.length, showPiSetup])

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        !frameRef.current?.contains(event.target)
      ) {
        onClose()
      }
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => document.removeEventListener(
      'pointerdown',
      handlePointerDown,
      true
    )
  }, [onClose])

  return (
    <div
      ref={frameRef}
      className="workspaceAgentPicker"
      role="dialog"
      aria-modal="false"
      aria-labelledby="workspace-agent-picker-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
          return
        }
        if (event.target instanceof HTMLSelectElement) return
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        const buttons = getAgentButtons(frameRef.current)
        if (buttons.length === 0) return
        event.preventDefault()
        const currentIndex = buttons.indexOf(
          document.activeElement as HTMLButtonElement
        )
        const delta = event.key === 'ArrowDown' ? 1 : -1
        const nextIndex = currentIndex < 0
          ? delta > 0 ? 0 : buttons.length - 1
          : (currentIndex + delta + buttons.length) % buttons.length
        buttons[nextIndex]?.focus()
      }}
    >
      <header>
        <span className="workspaceAgentPickerMark" aria-hidden="true">
          <IconSparkles size={15} stroke={1.75} />
        </span>
        <span>
          <strong id="workspace-agent-picker-title">
            {t('agent.chooseAgent')}
          </strong>
          <small>{t(modelConnections ? 'agent.chooseModelDescription' : 'agent.chooseAgentDescription')}</small>
        </span>
        <button
          type="button"
          className="workspaceAgentPickerRefresh"
          data-loading={state.status === 'loading' ? 'true' : undefined}
          aria-label={t('agent.refreshAgents')}
          title={t('agent.refreshAgents')}
          disabled={state.status === 'loading' || isStarting}
          onClick={onRefresh}
        >
          <IconRefresh size={14} stroke={1.75} aria-hidden="true" />
        </button>
        <button
          ref={closeRef}
          type="button"
          className="workspaceAgentPickerClose"
          aria-label={t('common.close')}
          onClick={onClose}
        >
          <IconX size={15} stroke={1.8} aria-hidden="true" />
        </button>
      </header>

      <div className="workspaceAgentPickerList">
        {nativeModels.map((agent) => (
          <AgentChoice key={agent.id} agent={agent}
            isDefault={agent.id === defaultAgentId} disabled={isStarting} onSelect={onSelect} />
        ))}
        {showPiSetup ? (
          <button type="button" className="workspaceAgentPickerChoice workspaceAgentPickerPiSetup"
            data-agent-setup="pi" disabled={isStarting} onClick={onManageConnections}>
            <span className="workspaceAgentPickerChoiceIcon" aria-hidden="true">
              <IconSparkles size={16} stroke={1.75} />
            </span>
            <span className="workspaceAgentPickerChoiceText">
              <span className="workspaceAgentPickerChoiceTitle">
                <strong>{t(nativeModels.length ? 'agent.piManageConnections' : 'agent.piBuiltIn')}</strong>
                <small>{t('agent.catalogBundled')}</small>
              </span>
              <p>{t(nativeModels.length ? 'agent.piManageDescription' : 'agent.piSetupDescription')}</p>
            </span>
            <small className="workspaceAgentPickerPiAction">{t('agent.piConfigure')}</small>
          </button>
        ) : null}
        {otherAgents.map((agent) => (
          <AgentChoice
            key={agent.id}
            agent={agent}
            isDefault={agent.id === defaultAgentId}
            disabled={isStarting}
            onSelect={onSelect}
          />
        ))}
        {agents.length === 0 && state.status === 'loading' ? (
          <div className="workspaceAgentPickerState" role="status">
            <span aria-hidden="true" />
            {t('agent.discoveringAgents')}
          </div>
        ) : null}
        {agents.length === 0 && state.status === 'error' ? (
          <div className="workspaceAgentPickerState" role="alert">
            {t('agent.agentDiscoveryFailed', {
              message: state.error ?? ''
            })}
          </div>
        ) : null}
        {agents.length === 0 && state.status === 'ready' ? (
          <div className="workspaceAgentPickerState">
            {t(modelConnections ? 'agent.modelCatalogUnavailable' : 'agent.catalogUnavailable')}
          </div>
        ) : null}
        {onManageConnections ? (
          <div className="workspaceAgentPickerManageFrame">
            <button
              type="button"
              className="workspaceAgentPickerManage"
              onClick={onManageConnections}
            >
              <span aria-hidden="true">
                <IconSettings size={14} stroke={1.75} />
              </span>
              <span>
                <strong>{t(modelConnections ? 'agent.manageModelConnections' : 'agent.manageConnections')}</strong>
                <small>{t('agent.manageConnectionsDescription')}</small>
              </span>
            </button>
            {!modelConnections ? <a
              className="workspaceAgentPickerDocs"
              href={HELP_EXTERNAL_URLS.acpSetup}
              target="_blank"
              rel="noreferrer"
            >
              <span>{t('agent.acpSetupGuide')}</span>
              <IconExternalLink size={12} stroke={1.75} aria-hidden="true" />
            </a> : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function AgentChoice({
  agent,
  isDefault,
  disabled,
  onSelect
}: {
  agent: WorkspaceAgentCatalogEntry
  isDefault: boolean
  disabled: boolean
  onSelect(agentId: string): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <button
      type="button"
      className="workspaceAgentPickerChoice"
      data-agent-id={agent.id}
      disabled={disabled}
      onClick={() => onSelect(agent.id)}
    >
      <span className="workspaceAgentPickerChoiceIcon" aria-hidden="true">
        <IconRobot size={15} stroke={1.65} />
      </span>
      <span className="workspaceAgentPickerChoiceText">
        <span className="workspaceAgentPickerChoiceTitle">
          <strong>{agent.name}</strong>
          <small>
            {t(agent.source === 'bundled'
              ? 'agent.catalogBundled'
              : agent.source === 'configured'
                ? 'agent.catalogConfigured'
                : 'agent.catalogDetected')}
          </small>
        </span>
        {agent.description ? <p>{agent.description}</p> : null}
      </span>
      {isDefault ? (
        <small className="workspaceAgentPickerDefault">
          <IconCheck size={11} stroke={2} aria-hidden="true" />
          {t('agent.catalogDefault')}
        </small>
      ) : null}
    </button>
  )
}

function getAgentButtons(frame: HTMLDivElement | null): HTMLButtonElement[] {
  return frame
    ? [...frame.querySelectorAll<HTMLButtonElement>(
        '.workspaceAgentPickerChoice:not(:disabled), ' +
        '.workspaceAgentPickerManage:not(:disabled)'
      )]
    : []
}
