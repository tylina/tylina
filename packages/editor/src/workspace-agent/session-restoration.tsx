import IconHistory from '@tabler/icons-react/dist/esm/icons/IconHistory.mjs'
import IconInfoCircle from '@tabler/icons-react/dist/esm/icons/IconInfoCircle.mjs'
import type { JSX } from 'react'

import type {
  WorkspaceAgentSessionRestoration
} from '@tylina/editor-host/workspace-agent'
import { useI18n } from '../app/locale'

export function WorkspaceAgentSessionRestorationNotice({
  restoration
}: {
  restoration: WorkspaceAgentSessionRestoration | null
}): JSX.Element | null {
  const { t } = useI18n()
  if (!restoration) return null
  if (restoration.mode === 'loaded' && !restoration.truncated) return null
  return (
    <div
      className="workspaceAgentSessionRestorationNotice"
      role="status"
    >
      {restoration.mode === 'resumed' ? (
        <IconHistory size={14} stroke={1.7} aria-hidden="true" />
      ) : (
        <IconInfoCircle size={14} stroke={1.7} aria-hidden="true" />
      )}
      <span>
        {restoration.mode === 'resumed'
          ? t('agent.resumedWithoutHistory')
          : t('agent.restoredHistoryTruncated')}
      </span>
    </div>
  )
}
