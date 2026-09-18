import IconDownload from '@tabler/icons-react/dist/esm/icons/IconDownload.mjs'
import type { WorkspaceAgentApi } from '@tylina/editor-host/workspace-agent'
import type { JSX } from 'react'

import { useI18n } from '../app/locale'

export function WorkspaceAgentSessionLogAction({
  api,
  sessionId,
  onError
}: {
  api: Pick<WorkspaceAgentApi, 'downloadSessionLog'>
  sessionId: string | null
  onError(message: string): void
}): JSX.Element | null {
  const { t } = useI18n()
  if (!api.downloadSessionLog || !sessionId) return null
  return (
    <button
      type="button"
      className="workspaceAgentDockAction"
      aria-label={t('agent.downloadSessionLog')}
      title={t('agent.downloadSessionLog')}
      onClick={() => {
        void api.downloadSessionLog?.({ sessionId }).catch((error) => {
          const message = error instanceof Error ? error.message : String(error)
          onError(t('agent.sessionLogFailed', { message }))
        })
      }}
    >
      <IconDownload size={15} stroke={1.8} aria-hidden="true" />
    </button>
  )
}
