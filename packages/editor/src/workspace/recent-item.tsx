import { useMemo, type JSX, type MouseEvent } from 'react'
import IconDots from '@tabler/icons-react/dist/esm/icons/IconDots.mjs'
import { useI18n } from '../app/locale'
import type { WorkspaceSidebarRecentEntry } from './ui-model'

export function WorkspaceRecentItem({
  entry,
  isPendingDelete,
  onCancelDelete,
  onConfirmDelete,
  onOpen,
  onContextMenu
}: {
  entry: WorkspaceSidebarRecentEntry
  isPendingDelete: boolean
  onCancelDelete: () => void
  onConfirmDelete: () => void
  onOpen: () => void
  onContextMenu: (event: MouseEvent<HTMLElement>) => void
}): JSX.Element {
  const { t, locale } = useI18n()
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }), [locale])
  const deleteCopy = createRecentDeleteCopy(entry, t)

  return (
    <div
      className="workspaceRecentItem"
      data-active={entry.isActive ? 'true' : 'false'}
      onContextMenu={onContextMenu}
    >
      <button
        className="workspaceRecentButton"
        data-recent-kind={entry.kind}
        data-active={entry.isActive ? 'true' : 'false'}
        aria-current={entry.isActive ? 'page' : undefined}
        type="button"
        title={entry.mainFilePath ?? entry.rootPath}
        onClick={onOpen}
      >
        <span className="workspaceRecentText">
          <span className="workspaceRecentHeading">
            <span className="workspaceRecentTitle">{entry.title}</span>
            <span className="workspaceRecentKind">{createRecentKindLabel(entry.kind, t)}</span>
          </span>
          <span className="workspaceRecentMeta">
            <time dateTime={new Date(entry.updatedAt).toISOString()}>{dateFormat.format(entry.updatedAt)}</time>
            <span className="workspaceRecentPath">{entry.kind === 'untitled' ? entry.contentSummary : entry.pathSummary}</span>
          </span>
          {entry.kind !== 'untitled' && entry.contentSummary ? (
            <span className="workspaceRecentSummary">{entry.contentSummary}</span>
          ) : null}
        </span>
      </button>
      <button
        className="workspaceRecentDeleteButton"
        data-workspace-action="recent-actions"
        data-focus-return-target="workspace-library-toggle"
        type="button"
        title={t('workspace.recentActions', { name: entry.title })}
        aria-label={t('workspace.recentActions', { name: entry.title })}
        aria-haspopup="menu"
        onClick={onContextMenu}
      >
        <IconDots size={14} stroke={2} aria-hidden="true" />
      </button>
      {isPendingDelete ? (
        <div
          className="workspaceRecentDeleteConfirm"
          role="alertdialog"
          aria-label={deleteCopy.title}
        >
          <span className="workspaceRecentDeleteConfirmText">
            <strong>{deleteCopy.title}</strong>
            <span>{deleteCopy.description}</span>
          </span>
          <span className="workspaceRecentDeleteConfirmActions">
            <button
              className="workspaceRecentDeleteConfirmButton"
              data-workspace-action="cancel-delete-recent"
              type="button"
              onClick={onCancelDelete}
            >
              {t('workspace.cancel')}
            </button>
            <button
              className="workspaceRecentDeleteConfirmButton"
              data-destructive={deleteCopy.isDestructive ? 'true' : 'false'}
              data-workspace-action="confirm-delete-recent"
              type="button"
              onClick={onConfirmDelete}
            >
              {deleteCopy.confirmLabel}
            </button>
          </span>
        </div>
      ) : null}
    </div>
  )
}

function createRecentDeleteCopy(
  entry: WorkspaceSidebarRecentEntry,
  t: ReturnType<typeof useI18n>['t']
): {
  title: string
  description: string
  confirmLabel: string
  isDestructive: boolean
} {
  if (entry.kind === 'untitled') {
    return {
      title: t('workspace.deleteDraftTitle', { title: entry.title }),
      description: t('workspace.deleteDraftDescription'),
      confirmLabel: t('workspace.delete'),
      isDestructive: true
    }
  }

  return {
    title: t('workspace.removeRecentsTitle'),
    description: t('workspace.removeRecentsDescription'),
    confirmLabel: t('workspace.removeRecents'),
    isDestructive: false
  }
}

export function createRecentKindLabel(
  kind: WorkspaceSidebarRecentEntry['kind'],
  t?: ReturnType<typeof useI18n>['t']
): string {
  if (kind === 'workspace') {
    return t ? t('workspace.kindFolder') : 'Folder'
  }

  if (kind === 'file') {
    return t ? t('workspace.kindFile') : 'File'
  }

  return t ? t('workspace.kindDraft') : 'Draft'
}
