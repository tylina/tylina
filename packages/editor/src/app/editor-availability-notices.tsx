import { EngineOperationNotice } from './engine-operation-notice'
import type { JSX } from 'react'
import { useI18n } from './locale'

export function EditorAvailabilityNotices({
  compileError,
  providerUnavailable,
  showEngineOperations = true
}: {
  compileError: string | null
  providerUnavailable: boolean
  showEngineOperations?: boolean
}): JSX.Element {
  const { t } = useI18n()
  return (
    <>
      {showEngineOperations ? <EngineOperationNotice /> : null}
      {compileError ? (
        <div className="compileNotice" data-testid="compile-notice" role="status">
          <strong>{t('status.compileFailed')}</strong>
          <span>{compileError}</span>
        </div>
      ) : null}
      {providerUnavailable ? (
        <div
          className="providerNotice"
          data-testid="provider-notice"
          role="status"
          aria-label={`${t('status.engineUnavailable')} ${t('status.engineUnavailableDetail')}`}
        >
          <strong>{t('status.engineUnavailable')}</strong>
          <span>{t('status.engineUnavailableDetail')}</span>
        </div>
      ) : null}
    </>
  )
}
