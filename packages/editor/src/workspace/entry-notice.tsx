import IconAlertCircle from '@tabler/icons-react/dist/esm/icons/IconAlertCircle.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import { useI18n } from '../app/locale'

export function WorkspaceEntryNotice({ detail, onDismiss }: { detail: string | null; onDismiss?: () => void }) {
  const { t } = useI18n()
  if (detail === null) return null
  return <div className="workspaceEntryNotice" role="alert" data-workspace-entry-error>
    <IconAlertCircle size={16} stroke={1.7} aria-hidden="true" />
    <div><strong>{t('workspace.operationFailed')}</strong>
      <p>{detail || t('workspace.operationUnavailable')}</p>
    </div>
    <button type="button" onClick={onDismiss} title={t('common.close')} aria-label={t('common.close')}>
      <IconX size={15} stroke={1.7} />
    </button>
  </div>
}
