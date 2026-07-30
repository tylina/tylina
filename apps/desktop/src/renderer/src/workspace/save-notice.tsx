import IconAlertCircle from '@tabler/icons-react/dist/esm/icons/IconAlertCircle.mjs'
import { useEffect, useState, type JSX } from 'react'

import type { WorkspaceSaveIssue } from './use-workspace-durability'

export function WorkspaceSaveNotice({
  issue,
  message,
  saveLabel,
  saveAsLabel,
  onSave,
  onSaveAs
}: {
  issue: WorkspaceSaveIssue | null
  message: string
  saveLabel: string
  saveAsLabel: string
  onSave(): void
  onSaveAs(): void
}): JSX.Element | null {
  const [visibleMissingPath, setVisibleMissingPath] = useState<string | null>(null)
  const missingPath = issue?.kind === 'missing' ? issue.paths[0] ?? '' : null
  useEffect(() => {
    if (missingPath === null) {
      setVisibleMissingPath(null)
      return
    }
    const timeoutId = window.setTimeout(() => {
      setVisibleMissingPath(missingPath)
    }, 500)
    return () => window.clearTimeout(timeoutId)
  }, [missingPath])

  if (!issue) return null
  if (issue.kind === 'missing' && visibleMissingPath !== missingPath) return null
  return (
    <div className="workspaceSaveNotice" data-kind={issue.kind} role="alert">
      <IconAlertCircle size={16} stroke={1.8} />
      <span>{message}</span>
      <div className="workspaceSaveNoticeActions">
        {issue.kind === 'missing' ? (
          <button type="button" onClick={onSave}>{saveLabel}</button>
        ) : null}
        <button type="button" onClick={onSaveAs}>{saveAsLabel}</button>
      </div>
    </div>
  )
}
