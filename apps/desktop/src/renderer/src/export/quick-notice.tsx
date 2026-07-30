import type { JSX } from 'react'
import IconAlertCircle from '@tabler/icons-react/dist/esm/icons/IconAlertCircle.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconDownload from '@tabler/icons-react/dist/esm/icons/IconDownload.mjs'

import type { QuickExportNoticeState } from './use-export-controller'

export function QuickExportNotice({
  notice
}: {
  notice: QuickExportNoticeState
}): JSX.Element | null {
  if (!notice) {
    return null
  }
  const Icon =
    notice.kind === 'success'
      ? IconCheck
      : notice.kind === 'error'
        ? IconAlertCircle
        : IconDownload
  return (
    <div
      className={`quickExportNotice${notice.kind === 'error' ? ' isError' : ''}`}
      role={notice.kind === 'error' ? 'alert' : 'status'}
    >
      <Icon size={16} stroke={1.8} />
      <span>{notice.message}</span>
    </div>
  )
}
