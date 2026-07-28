import {
  IconCheck,
  IconRefresh,
  IconRobot,
  IconSparkles,
  IconX
} from '@tabler/icons-react'
import {
  useEffect,
  useRef
} from 'react'
import type { JSX } from 'react'

import type {
  WorkspaceAgentCatalogEntry
} from '../../../shared/workspace-agent'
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
  onClose
}: {
  state: WorkspaceAgentCatalogState
  defaultAgentId: string | null
  isStarting: boolean
  onRefresh(): void
  onSelect(agentId: string): void
  onClose(): void
}): JSX.Element {
  const { t } = useI18n()
  const frameRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const agents = state.catalog?.agents ?? []

  useEffect(() => {
    window.requestAnimationFrame(() => {
      const defaultButton = defaultAgentId
        ? getAgentButtons(frameRef.current).find(
            (button) => button.dataset.agentId === defaultAgentId
          )
        : null
      ;(defaultButton ?? closeRef.current)?.focus()
    })
  }, [defaultAgentId])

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
          <IconSparkles size={16} stroke={1.75} />
        </span>
        <span>
          <strong id="workspace-agent-picker-title">
            {t('agent.chooseAgent')}
          </strong>
          <small>{t('agent.chooseAgentDescription')}</small>
        </span>
        <button
          type="button"
          className="workspaceAgentPickerRefresh"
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
        {agents.map((agent) => (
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
      </div>

      <footer>
        <span>{t('agent.discoveryDoesNotRun')}</span>
        {state.status === 'loading' && agents.length > 0 ? (
          <small>{t('agent.refreshingAgents')}</small>
        ) : null}
      </footer>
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
        <IconRobot size={17} stroke={1.65} />
      </span>
      <span className="workspaceAgentPickerChoiceText">
        <span>
          <strong>{agent.name}</strong>
          <small>
            {t(agent.source === 'bundled'
              ? 'agent.catalogBundled'
              : agent.source === 'configured'
                ? 'agent.catalogConfigured'
                : 'agent.catalogDetected')}
          </small>
          {isDefault ? (
            <small className="workspaceAgentPickerDefault">
              <IconCheck size={11} stroke={2} aria-hidden="true" />
              {t('agent.catalogDefault')}
            </small>
          ) : null}
        </span>
        {agent.description ? <p>{agent.description}</p> : null}
        {agent.launchHint ? <code>{agent.launchHint}</code> : null}
      </span>
    </button>
  )
}

function getAgentButtons(frame: HTMLDivElement | null): HTMLButtonElement[] {
  return frame
    ? [...frame.querySelectorAll<HTMLButtonElement>(
        '.workspaceAgentPickerChoice:not(:disabled)'
      )]
    : []
}
