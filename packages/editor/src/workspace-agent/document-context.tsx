import IconAlertTriangle from '@tabler/icons-react/dist/esm/icons/IconAlertTriangle.mjs'
import IconFileText from '@tabler/icons-react/dist/esm/icons/IconFileText.mjs'
import IconRefresh from '@tabler/icons-react/dist/esm/icons/IconRefresh.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import type { JSX } from 'react'

import { useI18n } from '../app/locale'
import {
  createWorkspaceAgentDocumentContextEntryKey,
  type WorkspaceAgentDocumentContext,
  type WorkspaceAgentDocumentContextEntry
} from './document-context-model'

export function WorkspaceAgentDocumentContextPanel({
  context,
  dismissedEntryKeys,
  updateAvailable,
  disabled,
  onDismiss,
  onRestore,
  onUpdate
}: {
  context: WorkspaceAgentDocumentContext
  dismissedEntryKeys: ReadonlySet<string>
  updateAvailable: boolean
  disabled: boolean
  onDismiss(entry: WorkspaceAgentDocumentContextEntry): void
  onRestore(): void
  onUpdate(): void
}): JSX.Element {
  const { t } = useI18n()
  const visibleEntries = context.entries.filter(
    (entry) => !dismissedEntryKeys.has(
      createWorkspaceAgentDocumentContextEntryKey(entry)
    )
  )
  const removedCount = context.entries.length - visibleEntries.length

  return (
    <section
      className="workspaceAgentDocumentContext"
      aria-label={t('agent.currentDocumentContext')}
      title={context.workspaceName}
    >
      {visibleEntries.map((entry) => (
        <div
          key={createWorkspaceAgentDocumentContextEntryKey(entry)}
          className="workspaceAgentDocumentContextEntry"
          data-agent-document-context-entry={entry.attachment.path}
        >
          <span aria-hidden="true">
            <IconFileText size={14} stroke={1.7} />
          </span>
          <span>
            <strong>{entry.name}</strong>
            <small>
              {formatDocumentContextRoles(entry, t)}
              {entry.attachment.path === entry.name
                ? ''
                : ` · ${entry.attachment.path}`}
            </small>
          </span>
          <button
            type="button"
            disabled={disabled}
            aria-label={t('agent.removeDocumentContext', { name: entry.name })}
            title={t('agent.removeDocumentContext', { name: entry.name })}
            onClick={() => onDismiss(entry)}
          >
            <IconX size={13} stroke={1.8} aria-hidden="true" />
          </button>
        </div>
      ))}

      {updateAvailable ? (
        <button
          type="button"
          className="workspaceAgentDocumentContextUpdate"
          data-agent-document-context-update
          disabled={disabled}
          aria-label={t('agent.documentContextChanged')}
          title={t('agent.documentContextChanged')}
          onClick={onUpdate}
        >
          <IconRefresh size={12} stroke={1.8} aria-hidden="true" />
          <span>{t('agent.updateDocumentContext')}</span>
        </button>
      ) : null}

      {removedCount > 0 ? (
        <button
          type="button"
          className="workspaceAgentDocumentContextRestore"
          disabled={disabled}
          onClick={onRestore}
        >
          <IconRefresh size={12} stroke={1.8} aria-hidden="true" />
          <span>{t('agent.restoreDocumentContext')}</span>
        </button>
      ) : null}

      {context.issues.map((issue) => (
        <div
          key={`${issue.role}:${issue.reason}:${issue.path ?? ''}`}
          className="workspaceAgentDocumentContextIssue"
          role="status"
        >
          <IconAlertTriangle size={13} stroke={1.8} aria-hidden="true" />
          <span>
            <strong>
              {issue.reason === 'not-configured'
                ? t('agent.mainFileNotConfigured')
                : t('agent.documentContextUnavailable')}
            </strong>
            {issue.path ? <small>{issue.path}</small> : null}
          </span>
        </div>
      ))}
    </section>
  )
}

function formatDocumentContextRoles(
  entry: WorkspaceAgentDocumentContextEntry,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (entry.roles.includes('main') && entry.roles.includes('active')) {
    return t('agent.mainAndActiveFile')
  }
  return entry.roles.includes('main')
    ? t('agent.mainFile')
    : t('agent.activeFile')
}
