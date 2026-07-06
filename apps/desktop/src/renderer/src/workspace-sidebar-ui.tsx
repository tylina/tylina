import { useEffect, useState } from 'react'
import type { CSSProperties, JSX } from 'react'
import {
  IconBook,
  IconChevronDown,
  IconDatabase,
  IconFile,
  IconFileDescription,
  IconFileTypography,
  IconFolder,
  IconHierarchy,
  IconHistory,
  IconListTree,
  IconPhoto,
  IconPlus,
  IconSearch,
  IconX
} from '@tabler/icons-react'
import type { Icon } from '@tabler/icons-react'

import type {
  WorkspaceSidebarModel,
  WorkspaceSidebarRecentEntry
} from './workspace-ui-model'

type WorkspaceSidebarView = 'workspaces' | 'files' | 'outline'

export function WorkspaceSidebar({
  model,
  onRequestOpenItem,
  onCreateDraft,
  onOpenRecentEntry,
  onDeleteRecentEntry,
  onOpenSourceFile,
  onSwitchMainFile
}: {
  model: WorkspaceSidebarModel
  onRequestOpenItem: () => Promise<'file' | 'workspace' | null>
  onCreateDraft: () => void
  onOpenRecentEntry: (entry: WorkspaceSidebarRecentEntry) => void
  onDeleteRecentEntry: (entry: WorkspaceSidebarRecentEntry) => void
  onOpenSourceFile: (filePath: string) => void
  onSwitchMainFile: (filePath: string) => void
}): JSX.Element {
  const activeWorkspaces = model.workspaces.filter((workspace) => workspace.isActive)
  const activeRecentEntry = model.recentEntries.find((entry) => entry.isActive)
  const canShowFiles = activeRecentEntry?.kind === 'workspace'
  const [workspaceSidebarView, setWorkspaceSidebarView] =
    useState<WorkspaceSidebarView>(() => (canShowFiles ? 'files' : 'workspaces'))
  const [isWorkspaceSidebarChromeRevealed, setIsWorkspaceSidebarChromeRevealed] =
    useState(false)
  const [pendingDeleteRecentEntryId, setPendingDeleteRecentEntryId] = useState<string | null>(null)
  const ViewIcon = createWorkspaceSidebarViewIcon(workspaceSidebarView)

  useEffect(() => {
    if (activeRecentEntry?.kind === 'workspace') {
      setWorkspaceSidebarView('files')
      return
    }

    setWorkspaceSidebarView((currentView) => (currentView === 'files' ? 'workspaces' : currentView))
  }, [activeRecentEntry?.id, activeRecentEntry?.kind])

  return (
    <aside
      className="workspaceSidebar"
      data-testid="workspace-sidebar"
      data-collapsed={model.isCollapsed ? 'true' : 'false'}
      data-chrome-revealed={isWorkspaceSidebarChromeRevealed ? 'true' : 'false'}
      aria-label="Workspaces"
      onPointerMove={(event) => {
        setIsWorkspaceSidebarChromeRevealed(
          isPointerNearWorkspaceSidebarChrome(event.currentTarget, event.clientX, event.clientY)
        )
      }}
      onPointerLeave={() => setIsWorkspaceSidebarChromeRevealed(false)}
    >
      {model.isCollapsed ? null : (
        <div className="workspaceSidebarBody">
          <div className="workspaceSidebarHeader">
            <button
              className="workspaceSidebarViewToggle"
              data-sidebar-view-toggle
              type="button"
              title={`Switch from ${createWorkspaceSidebarTitle(workspaceSidebarView)}`}
              aria-label={`Switch from ${createWorkspaceSidebarTitle(workspaceSidebarView)}`}
              onClick={() =>
                setWorkspaceSidebarView((currentView) =>
                  createNextWorkspaceSidebarView(currentView, { canShowFiles })
                )
              }
            >
              <ViewIcon size={16} stroke={1.8} aria-hidden="true" />
            </button>
            <span className="workspaceSidebarTitle">
              {createWorkspaceSidebarTitle(workspaceSidebarView)}
            </span>
            <span
              className="workspaceSidebarChromeIcon"
              data-sidebar-icon="search"
              aria-hidden="true"
            >
              <IconSearch size={16} stroke={1.8} />
            </span>
          </div>
          {workspaceSidebarView === 'workspaces' ? (
            <section className="workspaceSidebarRecent" aria-label="Recent workspaces">
              <div className="workspaceRecentList">
                {model.recentEntries.map((entry) => (
                  <WorkspaceRecentItem
                    entry={entry}
                    isPendingDelete={pendingDeleteRecentEntryId === entry.id}
                    key={entry.id}
                    onCancelDelete={() => setPendingDeleteRecentEntryId(null)}
                    onConfirmDelete={() => {
                      setPendingDeleteRecentEntryId(null)
                      onDeleteRecentEntry(entry)
                    }}
                    onOpen={() => {
                      if (entry.isActive) {
                        return
                      }
                      setPendingDeleteRecentEntryId(null)
                      onOpenRecentEntry(entry)
                      setWorkspaceSidebarView(entry.kind === 'workspace' ? 'files' : 'workspaces')
                    }}
                    onRequestDelete={() => setPendingDeleteRecentEntryId(entry.id)}
                  />
                ))}
                <div className="workspaceRecentCreateSlot" aria-label="Create untitled draft">
                  <button
                    className="workspaceRecentCreateIconButton"
                    data-workspace-action="new-draft"
                    type="button"
                    title="New untitled"
                    aria-label="New untitled"
                    onClick={() => {
                      setPendingDeleteRecentEntryId(null)
                      onCreateDraft()
                    }}
                  >
                    <IconPlus size={17} stroke={1.9} aria-hidden="true" />
                  </button>
                  <button
                    className="workspaceRecentCreateIconButton"
                    data-workspace-action="open-item"
                    type="button"
                    title="Open Typst file or folder"
                    aria-label="Open Typst file or folder"
                    onClick={() => {
                      void onRequestOpenItem().then((kind) => {
                        if (kind === 'workspace') {
                          setWorkspaceSidebarView('files')
                        }
                      })
                    }}
                  >
                    <IconFolder size={16} stroke={1.8} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </section>
          ) : workspaceSidebarView === 'files' ? (
            canShowFiles ? activeWorkspaces.map((workspace) => (
              <section
                className="workspaceGroup"
                data-workspace-kind={workspace.kind}
                data-active={workspace.isActive ? 'true' : 'false'}
                data-unsaved={workspace.hasUnsavedChanges ? 'true' : 'false'}
                key={workspace.id}
              >
                <div className="workspaceCurrentHeader workspaceGroupHeader">
                  <span className="workspaceGroupTitle">
                    <span className="workspaceCurrentTitle">{workspace.label}</span>
                    {workspace.hasUnsavedChanges ? (
                      <span className="workspaceUnsavedDot" aria-label="Unsaved changes" />
                    ) : null}
                  </span>
                  <span className="workspaceGroupKind">{workspace.kind}</span>
                </div>
                <div
                  className="workspaceGroupMeta"
                  aria-label={createWorkspaceGroupMetaLabel({
                    sourceFileCount: workspace.sourceFileCount,
                    resourceCount: workspace.resourceCount
                  })}
                >
                  <span>{workspace.sourceFileCount} typ</span>
                  <span className="workspaceGroupMetaDivider" aria-hidden="true">
                    /
                  </span>
                  <span>
                    {workspace.resourceCount} resource{workspace.resourceCount === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="workspaceFileTree">
                  {workspace.treeItems.map((item) =>
                    item.kind === 'folder' ? (
                      <div
                        className="workspaceFolderItem"
                        data-expanded={item.isExpanded ? 'true' : 'false'}
                        key={item.path}
                        style={
                          {
                            '--workspace-file-indent': `${item.depth * 14}px`
                          } as CSSProperties
                        }
                        title={item.relativePath}
                      >
                        <span className="workspaceTreeIcon" aria-hidden="true">
                          <IconChevronDown size={13} stroke={1.8} />
                        </span>
                        <span
                          className="workspaceTreeIcon workspaceTreeIconFolder"
                          aria-hidden="true"
                        >
                          <IconFolder size={15} stroke={1.7} />
                        </span>
                        <span className="workspaceFileName">{item.name}</span>
                      </div>
                    ) : (
                      <button
                        className="workspaceFileButton"
                        data-active={item.isActive ? 'true' : 'false'}
                        data-main={item.isMain ? 'true' : 'false'}
                        data-can-open-main={item.canOpenAsMain ? 'true' : 'false'}
                        key={item.path}
                        style={
                          {
                            '--workspace-file-indent': `${item.depth * 14}px`
                          } as CSSProperties
                        }
                        type="button"
                        title={item.relativePath}
                        onClick={() => {
                          if (item.canOpenAsMain) {
                            onOpenSourceFile(item.path)
                          }
                        }}
                        onDoubleClick={() => {
                          if (item.canOpenAsMain) {
                            onSwitchMainFile(item.path)
                          }
                        }}
                      >
                        <span
                          className="workspaceTreeIcon workspaceTreeIconFile"
                          data-workspace-file-icon={item.canOpenAsMain ? 'typst' : 'file'}
                          aria-hidden="true"
                        >
                          {item.canOpenAsMain ? (
                            <IconFileTypography size={15} stroke={1.65} />
                          ) : (
                            <IconFile size={15} stroke={1.65} />
                          )}
                        </span>
                        <span className="workspaceFileName">{item.name}</span>
                        {item.isMain ? <span className="workspaceFileMain">main</span> : null}
                      </button>
                    )
                  )}
                </div>
                {workspace.resources.length > 0 ? (
                  <div className="workspaceResourceTree" aria-label={`${workspace.label} resources`}>
                    <div className="workspaceSubsectionLabel">Resources</div>
                    {workspace.resources.map((resource) => (
                      <div
                        className="workspaceResourceItem"
                        key={resource.path}
                        title={resource.relativePath}
                      >
                        <span
                          className="workspaceTreeIcon workspaceTreeIconResource"
                          data-workspace-resource-icon={resource.kind}
                          aria-hidden="true"
                        >
                          {renderWorkspaceResourceIcon(resource.kind)}
                        </span>
                        <span>{resource.name}</span>
                        <span>{resource.kind}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            )) : null
          ) : (
            <section className="workspaceSidebarOutline" aria-label="Document outline">
              <div className="workspaceOutlineEmpty">
                Tinymist documentSymbol outline will appear here.
              </div>
            </section>
          )}
        </div>
      )}
    </aside>
  )
}

function WorkspaceRecentItem({
  entry,
  isPendingDelete,
  onCancelDelete,
  onConfirmDelete,
  onOpen,
  onRequestDelete
}: {
  entry: WorkspaceSidebarRecentEntry
  isPendingDelete: boolean
  onCancelDelete: () => void
  onConfirmDelete: () => void
  onOpen: () => void
  onRequestDelete: () => void
}): JSX.Element {
  const deleteCopy = createRecentDeleteCopy(entry)

  return (
    <div className="workspaceRecentItem" data-active={entry.isActive ? 'true' : 'false'}>
      <button
        className="workspaceRecentButton"
        data-recent-kind={entry.kind}
        data-active={entry.isActive ? 'true' : 'false'}
        disabled={entry.isActive}
        type="button"
        title={entry.mainFilePath ?? entry.rootPath}
        onClick={onOpen}
      >
        <span className="workspaceRecentText">
          <span className="workspaceRecentHeading">
            <span className="workspaceRecentTitle">{entry.title}</span>
            <span className="workspaceRecentKind">{createRecentKindLabel(entry.kind)}</span>
          </span>
          <span className="workspaceRecentPath">{entry.pathSummary}</span>
          {entry.contentSummary ? (
            <span className="workspaceRecentSummary">{entry.contentSummary}</span>
          ) : null}
        </span>
      </button>
      <button
        className="workspaceRecentDeleteButton"
        data-workspace-action="delete-recent"
        type="button"
        title={`Remove ${entry.title}`}
        aria-label={`Remove ${entry.title}`}
        onClick={onRequestDelete}
      >
        <IconX size={14} stroke={2} aria-hidden="true" />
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
              Cancel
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

function createRecentDeleteCopy(entry: WorkspaceSidebarRecentEntry): {
  title: string
  description: string
  confirmLabel: string
  isDestructive: boolean
} {
  if (entry.kind === 'untitled') {
    return {
      title: `Delete this ${entry.title}?`,
      description: 'This removes the saved Tylina draft.',
      confirmLabel: 'Delete',
      isDestructive: true
    }
  }

  return {
    title: 'Remove from Recents?',
    description: 'This does not delete files on disk.',
    confirmLabel: 'Remove from Recents',
    isDestructive: false
  }
}

function renderWorkspaceResourceIcon(
  kind: WorkspaceSidebarModel['workspaces'][number]['resources'][number]['kind']
): JSX.Element {
  const ResourceIcon = createWorkspaceResourceIcon(kind)
  return <ResourceIcon size={14} stroke={1.65} />
}

function createWorkspaceResourceIcon(
  kind: WorkspaceSidebarModel['workspaces'][number]['resources'][number]['kind']
): Icon {
  if (kind === 'image') {
    return IconPhoto
  }

  if (kind === 'data') {
    return IconDatabase
  }

  if (kind === 'bibliography') {
    return IconBook
  }

  return IconFileDescription
}

function isPointerNearWorkspaceSidebarChrome(
  element: HTMLElement,
  clientX: number,
  clientY: number
): boolean {
  const rect = element.getBoundingClientRect()
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
    return false
  }

  return clientY - rect.top <= 84 || rect.bottom - clientY <= 84
}

function createWorkspaceSidebarTitle(view: WorkspaceSidebarView): string {
  if (view === 'files') {
    return 'Files'
  }

  if (view === 'outline') {
    return 'Outline'
  }

  return 'Workspaces'
}

function createNextWorkspaceSidebarView(
  currentView: WorkspaceSidebarView,
  { canShowFiles }: { canShowFiles: boolean }
): WorkspaceSidebarView {
  if (currentView === 'workspaces') {
    return canShowFiles ? 'files' : 'outline'
  }

  if (currentView === 'files') {
    return 'outline'
  }

  return 'workspaces'
}

function createWorkspaceSidebarViewIcon(view: WorkspaceSidebarView): typeof IconHistory {
  if (view === 'files') {
    return IconListTree
  }

  if (view === 'outline') {
    return IconHierarchy
  }

  return IconHistory
}

function createWorkspaceGroupMetaLabel({
  sourceFileCount,
  resourceCount
}: {
  sourceFileCount: number
  resourceCount: number
}): string {
  return `${sourceFileCount} ${sourceFileCount === 1 ? 'Typst file' : 'Typst files'}, ${resourceCount} ${
    resourceCount === 1 ? 'workspace resource' : 'workspace resources'
  }`
}

function createRecentKindLabel(kind: WorkspaceSidebarRecentEntry['kind']): string {
  if (kind === 'workspace') {
    return 'Folder'
  }

  if (kind === 'file') {
    return 'File'
  }

  return 'Draft'
}
