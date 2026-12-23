import { useCallback, type ReactNode } from 'react'
import type { WorkspaceAgentSessionStatus } from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'
import type { WorkspaceAgentCatalogState } from './agent-catalog'
import type { WorkspaceAgentSessionController } from './session-controller'
import { WorkspaceAgentPicker } from './agent-picker'
import { WorkspaceAgentSessionSwitcher } from './session-switcher'

export function WorkspaceAgentHeader({ controller, agentCatalog, defaultAgentId, isAgentPickerOpen,
  onAgentPickerOpenChange, onManageConnections, onCloseSession, workingSessionCount, status, modelConnections, nativeModelConnections, headerActions
}: {
  controller: WorkspaceAgentSessionController
  agentCatalog: WorkspaceAgentCatalogState
  defaultAgentId: string | null
  isAgentPickerOpen: boolean
  onAgentPickerOpenChange(open: boolean): void
  onManageConnections?(): void
  onCloseSession(sessionId: string): void
  workingSessionCount: number
  status: WorkspaceAgentSessionStatus | null
  modelConnections: boolean
  nativeModelConnections?: boolean
  headerActions?: ReactNode
}) {
  const { t } = useI18n()
  const onLoadHistory = useCallback((sessionId: string, cursor?: string | null) => {
    void controller.loadSessionHistory(sessionId, cursor)
  }, [controller.loadSessionHistory])
  return <>
    <header className="workspaceAgentHeader">
      <WorkspaceAgentSessionSwitcher
        sessions={controller.sessions}
        activeSessionId={controller.activeSessionId}
        isStarting={controller.isStarting}
        isRestoring={controller.isRestoring}
        sessionHistory={controller.sessionHistory}
        savedHistorySourceId={controller.savedHistorySourceId}
        onSelect={controller.selectSession}
        onClose={onCloseSession}
        onNewConversation={() => onAgentPickerOpenChange(true)}
        onLoadSessionHistory={onLoadHistory}
        onRestoreConversation={controller.restoreConversation}
        onDeleteConversation={controller.deleteConversation}
      />
      <div className="workspaceAgentHeaderMeta">
        {controller.isStarting ? <span className="workspaceAgentHeaderStatus">
          <span aria-hidden="true" />{t('agent.startingConversation')}
        </span> : workingSessionCount > 0 ? <span className="workspaceAgentHeaderStatus">
          <span aria-hidden="true" />{status === 'running' || status === 'cancelling'
            ? t('agent.working') : t('agent.backgroundWorking', { count: workingSessionCount })}
        </span> : null}
        {headerActions}
      </div>
    </header>
    {isAgentPickerOpen ? <WorkspaceAgentPicker
      state={agentCatalog}
      defaultAgentId={defaultAgentId}
      isStarting={controller.isStarting || controller.isRestoring}
      modelConnections={modelConnections}
      nativeModelConnections={nativeModelConnections}
      onRefresh={agentCatalog.refresh}
      onSelect={(agentId) => { onAgentPickerOpenChange(false); void controller.startConversation(agentId) }}
      onManageConnections={onManageConnections ? () => { onAgentPickerOpenChange(false); onManageConnections() } : undefined}
      onClose={() => onAgentPickerOpenChange(false)}
    /> : null}
  </>
}
