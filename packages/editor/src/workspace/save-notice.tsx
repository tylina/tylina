import IconAlertCircle from '@tabler/icons-react/dist/esm/icons/IconAlertCircle.mjs'
import { useEffect, useState, type JSX } from 'react'

import type { WorkspaceSaveIssue } from './use-workspace-durability'

export function WorkspaceSaveNotice({
  issue,
  message,
  saveLabel,
  saveAsLabel,
  retryLabel,
  onRetry,
  useExternalVersionLabel,
  keepCurrentChangesLabel,
  onSave,
  onSaveAs,
  onUseExternalVersion,
  onKeepCurrentChanges
}: {
  issue: WorkspaceSaveIssue | null
  message: string
  saveLabel: string
  saveAsLabel: string
  retryLabel?: string
  onRetry?(): void
  useExternalVersionLabel: string
  keepCurrentChangesLabel: string
  onSave(): void
  onSaveAs?(): void
  onUseExternalVersion(): void
  onKeepCurrentChanges(): void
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
        {issue.kind === 'error' && onRetry ? <button type="button" onClick={onRetry}>{retryLabel}</button> : null}
        {onSaveAs ? <button type="button" onClick={onSaveAs}>{saveAsLabel}</button> : null}
        {issue.kind === 'conflict' ? (
          <>
            <button
              type="button"
              data-workspace-conflict-action="external"
              onClick={onUseExternalVersion}
            >
              {useExternalVersionLabel}
            </button>
            <button
              type="button"
              data-workspace-conflict-action="current"
              data-primary="true"
              onClick={onKeepCurrentChanges}
            >
              {keepCurrentChangesLabel}
            </button>
          </>
        ) : null}
      </div>
    </div>
  )
}
