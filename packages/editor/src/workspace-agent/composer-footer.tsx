import IconPlayerStop from '@tabler/icons-react/dist/esm/icons/IconPlayerStop.mjs'
import IconSend2 from '@tabler/icons-react/dist/esm/icons/IconSend2.mjs'
import type { JSX } from 'react'

import type {
  WorkspaceAgentSessionConfigOption,
  WorkspaceAgentSessionStatus,
  WorkspaceAgentUsage
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import { WorkspaceAgentSessionConfig } from './session-config'
import { WorkspaceAgentUsageIndicator } from './usage'

export type WorkspaceAgentFooterPopover = 'usage' | 'config' | null

export function WorkspaceAgentComposerFooter({
  sessionId,
  agentName,
  usage,
  configOptions,
  pendingConfigOptionId,
  status,
  canCompose,
  canPrompt,
  hasPrompt,
  activePopover,
  onActivePopoverChange,
  onOpenPopover,
  onConfigChange,
  onCancel
}: {
  sessionId: string | null
  agentName: string | null
  usage: WorkspaceAgentUsage | null
  configOptions: WorkspaceAgentSessionConfigOption[]
  pendingConfigOptionId: string | null
  status: WorkspaceAgentSessionStatus | null
  canCompose: boolean
  canPrompt: boolean
  hasPrompt: boolean
  activePopover: WorkspaceAgentFooterPopover
  onActivePopoverChange(popover: WorkspaceAgentFooterPopover): void
  onOpenPopover(): void
  onConfigChange(configId: string, value: string | boolean): void
  onCancel(): void
}): JSX.Element {
  const { t } = useI18n()
  const hasSession = sessionId !== null && agentName !== null
  const isRunning = status === 'running' || status === 'cancelling'
  return (
    <div className="workspaceAgentComposerFooter">
      {hasSession ? (
        <>
          <WorkspaceAgentUsageIndicator
            key={`usage:${sessionId}`}
            usage={usage}
            open={activePopover === 'usage'}
            onOpenChange={(open) => {
              onActivePopoverChange(open ? 'usage' : null)
            }}
            onOpen={onOpenPopover}
          />
          <WorkspaceAgentSessionConfig
            key={sessionId}
            agentName={agentName}
            options={configOptions}
            disabled={!canCompose}
            pendingOptionId={pendingConfigOptionId}
            open={activePopover === 'config'}
            onOpenChange={(open) => {
              onActivePopoverChange(open ? 'config' : null)
            }}
            onChange={onConfigChange}
            onOpen={onOpenPopover}
          />
        </>
      ) : null}
      {isRunning ? (
        <button
          type="button"
          className="workspaceAgentSend"
          data-mode="stop"
          disabled={status === 'cancelling'}
          aria-label={t('agent.stop')}
          title={t('agent.stop')}
          onClick={onCancel}
        >
          <IconPlayerStop size={14} stroke={1.8} aria-hidden="true" />
        </button>
      ) : (
        <button
          type="submit"
          className="workspaceAgentSend"
          disabled={!canPrompt || !hasPrompt}
          aria-label={t('agent.send')}
          title={t('agent.send')}
        >
          <IconSend2 size={15} stroke={1.8} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
