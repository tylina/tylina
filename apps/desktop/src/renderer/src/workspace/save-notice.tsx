import { IconAlertCircle } from '@tabler/icons-react'
import type { JSX } from 'react'

import type { WorkspaceSaveIssue } from './use-workspace-durability'

export function WorkspaceSaveNotice({
  issue,
  message,
  saveAsLabel,
  onSaveAs
}: {
  issue: WorkspaceSaveIssue | null
  message: string
  saveAsLabel: string
  onSaveAs(): void
}): JSX.Element | null {
  if (!issue) return null
  return (
    <div className="workspaceSaveNotice" role="alert">
      <IconAlertCircle size={16} stroke={1.8} />
      <span>{message}</span>
      <button type="button" onClick={onSaveAs}>{saveAsLabel}</button>
    </div>
  )
}
