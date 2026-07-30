import type { JSX } from 'react'
import IconAlertCircle from '@tabler/icons-react/dist/esm/icons/IconAlertCircle.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'

import type { ImagePasteNoticeState } from './use-image-paste-controller'

export function ImagePasteNotice({
  notice
}: {
  notice: ImagePasteNoticeState | null
}): JSX.Element | null {
  if (!notice) return null
  const Icon = notice.kind === 'success' ? IconCheck : IconAlertCircle
  return (
    <div
      className={`imagePasteNotice${notice.kind === 'error' ? ' isError' : ''}`}
      role={notice.kind === 'error' ? 'alert' : 'status'}
    >
      <Icon size={16} stroke={1.8} />
      <span>{notice.message}</span>
    </div>
  )
}
