import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, JSX, MouseEvent } from 'react'
import {
  IconBook,
  IconChevronDown,
  IconDatabase,
  IconFileDescription,
  IconFileTypography,
  IconFolder,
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
  WorkspaceSidebarRecentEntry,
  WorkspaceSidebarTreeItem,
  WorkspaceSidebarWorkspace
} from './ui-model'
import {
  WorkspaceDeleteDialog,
  WorkspaceNameDialog,
  WorkspaceRecentContextMenu,
  WorkspaceTreeContextMenu
} from './context-menu'
import type {
  WorkspaceContextMenuState,
  WorkspaceDeleteDialogRequest,
  WorkspaceNameDialogRequest,
  WorkspaceRecentContextMenuState
} from './context-menu'
import {
  createActiveWorkspaceFileExpansionKey,
  createWorkspaceTreeActiveRepresentativePath,
  createWorkspaceTreeAncestorRelativePaths,
  revealActiveWorkspaceFileAncestors
} from './tree-expansion'
import type {
  WorkspaceCreateEntryRequest,
  WorkspaceDeleteEntryRequest,
  WorkspaceRenameEntryRequest
} from '../../../shared/workspace-persistence'
import {
  WorkspaceSidebarTools,
  type WorkspaceSidebarTooling
} from './sidebar-tools'
import { useI18n } from '../app/locale'

type WorkspaceSidebarView = 'workspaces' | 'files'

export function WorkspaceSidebar({
  model,
  onRequestOpenItem,
  onCreateDraft,
  onOpenRecentEntry,
  onDeleteRecentEntry,
  onRenameRecentEntry = () => undefined,
  onOpenSourceFile,
  onSwitchMainFile,
  onCreateWorkspaceEntry = () => undefined,
  onRenameWorkspaceEntry = () => undefined,
  onDeleteWorkspaceEntry = () => undefined,
  onRevealWorkspacePath = () => undefined,
  onShowWorkspacePathInfo = () => undefined,
  onOpenWorkspacePath = () => undefined,
  onCopyWorkspaceText = () => undefined,
  tooling
}: {
  model: WorkspaceSidebarModel
  onRequestOpenItem: () => Promise<'file' | 'workspace' | null>
  onCreateDraft: () => void
  onOpenRecentEntry: (entry: WorkspaceSidebarRecentEntry) => void
  onDeleteRecentEntry: (entry: WorkspaceSidebarRecentEntry) => void
  onRenameRecentEntry?: (entry: WorkspaceSidebarRecentEntry, name: string) => void
  onOpenSourceFile: (filePath: string) => void
  onSwitchMainFile: (filePath: string) => void
  onCreateWorkspaceEntry?: (request: WorkspaceCreateEntryRequest) => void
  onRenameWorkspaceEntry?: (request: WorkspaceRenameEntryRequest) => void
  onDeleteWorkspaceEntry?: (request: WorkspaceDeleteEntryRequest) => void
  onRevealWorkspacePath?: (path: string) => void
  onShowWorkspacePathInfo?: (path: string) => void
  onOpenWorkspacePath?: (path: string) => void
  onCopyWorkspaceText?: (text: string) => void
  tooling?: WorkspaceSidebarTooling
}): JSX.Element {
  const { t } = useI18n()
  const activeWorkspaces = model.workspaces.filter((workspace) => workspace.isActive)
  const activeRecentEntry = model.recentEntries.find((entry) => entry.isActive)
  const canShowFiles = activeRecentEntry?.kind === 'workspace'
  const [workspaceSidebarView, setWorkspaceSidebarView] =
    useState<WorkspaceSidebarView>(() => (canShowFiles ? 'files' : 'workspaces'))
  const [isWorkspaceSidebarChromeRevealed, setIsWorkspaceSidebarChromeRevealed] =
    useState(false)
  const [pendingDeleteRecentEntryId, setPendingDeleteRecentEntryId] = useState<string | null>(null)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [workspaceSearchQuery, setWorkspaceSearchQuery] = useState('')
  const [fileNameSearchQuery, setFileNameSearchQuery] = useState('')
  const [fileContentSearchQuery, setFileContentSearchQuery] = useState('')
  const [expandedFolderPaths, setExpandedFolderPaths] = useState<ReadonlySet<string>>(
    () => new Set()
  )
  const [contextMenu, setContextMenu] = useState<WorkspaceContextMenuState | null>(null)
  const contextMenuRef = useRef<HTMLDivElement | null>(null)
  const [recentContextMenu, setRecentContextMenu] =
    useState<WorkspaceRecentContextMenuState | null>(null)
  const recentContextMenuRef = useRef<HTMLDivElement | null>(null)
  const [workspaceNameDialogRequest, setWorkspaceNameDialogRequest] =
    useState<WorkspaceNameDialogRequest | null>(null)
  const [workspaceDeleteDialogRequest, setWorkspaceDeleteDialogRequest] =
    useState<WorkspaceDeleteDialogRequest | null>(null)
  const ViewIcon = createWorkspaceSidebarViewIcon(workspaceSidebarView)
  const filteredRecentEntries = filterWorkspaceRecentEntries(
    model.recentEntries,
    workspaceSearchQuery
  )
  const activeFileExpansionKey = createActiveWorkspaceFileExpansionKey(activeWorkspaces)

  useEffect(() => {
    if (activeRecentEntry?.kind === 'workspace') {
      setWorkspaceSidebarView('files')
      return
    }

    setWorkspaceSidebarView((currentView) => (currentView === 'files' ? 'workspaces' : currentView))
  }, [activeRecentEntry?.id, activeRecentEntry?.kind])

  useEffect(() => {
    setContextMenu(null)
    setRecentContextMenu(null)
    setWorkspaceNameDialogRequest(null)
    setWorkspaceDeleteDialogRequest(null)
    setExpandedFolderPaths(new Set())
  }, [activeRecentEntry?.rootPath])

  useEffect(() => {
    setExpandedFolderPaths((currentPaths) =>
      revealActiveWorkspaceFileAncestors(currentPaths, activeWorkspaces)
    )
  }, [activeFileExpansionKey])

  useEffect(() => {
    if (!contextMenu && !recentContextMenu) {
      return
    }

    const closeOnOutsidePointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (
        target instanceof Node &&
        (contextMenuRef.current?.contains(target) || recentContextMenuRef.current?.contains(target))
      ) {
        return
      }
      setContextMenu(null)
      setRecentContextMenu(null)
    }
    const closeOnWindowBlur = (): void => {
      setContextMenu(null)
      setRecentContextMenu(null)
    }
    window.addEventListener('pointerdown', closeOnOutsidePointerDown, true)
    window.addEventListener('blur', closeOnWindowBlur)
    return () => {
      window.removeEventListener('pointerdown', closeOnOutsidePointerDown, true)
      window.removeEventListener('blur', closeOnWindowBlur)
    }
  }, [contextMenu, recentContextMenu])

  return (
    <aside
      className="workspaceSidebar"
      data-testid="workspace-sidebar"
      data-collapsed={model.isCollapsed ? 'true' : 'false'}
      data-chrome-revealed={isWorkspaceSidebarChromeRevealed ? 'true' : 'false'}
      aria-label={t('workspace.workspaces')}
      onPointerMove={(event) => {
        setIsWorkspaceSidebarChromeRevealed(
          isPointerNearWorkspaceSidebarChrome(event.currentTarget, event.clientX, event.clientY)
        )
      }}
      onPointerLeave={() => setIsWorkspaceSidebarChromeRevealed(false)}
    >
      {model.isCollapsed ? null : (
        <>
          <div className="workspaceSidebarBody">
          <div className="workspaceSidebarHeader">
            <button
              className="workspaceSidebarViewToggle"
              data-sidebar-view-toggle
              type="button"
              title={createWorkspaceSidebarTitle(workspaceSidebarView, t)}
              aria-label={createWorkspaceSidebarTitle(workspaceSidebarView, t)}
              onClick={() =>
                setWorkspaceSidebarView((currentView) =>
                  createNextWorkspaceSidebarView(currentView, { canShowFiles })
                )
              }
            >
              <ViewIcon size={16} stroke={1.8} aria-hidden="true" />
            </button>
            <span className="workspaceSidebarTitle">
              {createWorkspaceSidebarTitle(workspaceSidebarView, t)}
            </span>
            <button
              className="workspaceSidebarChromeIcon"
              data-sidebar-icon="search"
              data-search-open={isSearchOpen ? 'true' : 'false'}
              type="button"
              title={t('workspace.search', { name: createWorkspaceSidebarTitle(workspaceSidebarView, t) })}
              aria-label={t('workspace.search', { name: createWorkspaceSidebarTitle(workspaceSidebarView, t) })}
              onClick={() => setIsSearchOpen((isOpen) => !isOpen)}
            >
              <IconSearch size={16} stroke={1.8} />
            </button>
          </div>
          {isSearchOpen ? (
            workspaceSidebarView === 'workspaces' ? (
              <WorkspaceSidebarSearchField
                value={workspaceSearchQuery}
                autoFocus
                testId="workspace-search-input"
                placeholder={t('workspace.search', { name: createWorkspaceSidebarTitle(workspaceSidebarView, t) })}
                onChange={setWorkspaceSearchQuery}
                onClose={() => setIsSearchOpen(false)}
                onClear={() => setWorkspaceSearchQuery('')}
              />
            ) : (
              <div className="workspaceSidebarSearchFields">
                <WorkspaceSidebarSearchField
                  value={fileNameSearchQuery}
                  autoFocus
                  testId="file-name-search-input"
                  placeholder={t('workspace.searchFileNames')}
                  onChange={setFileNameSearchQuery}
                  onClose={() => setIsSearchOpen(false)}
                  onClear={() => setFileNameSearchQuery('')}
                />
                <WorkspaceSidebarSearchField
                  value={fileContentSearchQuery}
                  testId="file-content-search-input"
                  placeholder={t('workspace.searchFileContents')}
                  onChange={setFileContentSearchQuery}
                  onClose={() => setIsSearchOpen(false)}
                  onClear={() => setFileContentSearchQuery('')}
                />
              </div>
            )
          ) : null}
          {workspaceSidebarView === 'workspaces' ? (
            <section className="workspaceSidebarRecent" aria-label={t('workspace.recent')}>
              <div className="workspaceRecentList">
                {filteredRecentEntries.map((entry) => (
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
                    onContextMenu={(event) => {
                      event.preventDefault()
                      setPendingDeleteRecentEntryId(null)
                      setContextMenu(null)
                      setRecentContextMenu({ x: event.clientX, y: event.clientY, entry })
                    }}
                  />
                ))}
                <div className="workspaceRecentCreateSlot" aria-label="Create untitled draft">
                  <button
                    className="workspaceRecentCreateIconButton"
                    data-workspace-action="new-draft"
                    type="button"
                    title={t('workspace.newDraft')}
                    aria-label={t('workspace.newDraft')}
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
                    title={t('workspace.openItem')}
                    aria-label={t('workspace.openItem')}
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
          ) : (
            canShowFiles
              ? activeWorkspaces.map((workspace) => (
                  <WorkspaceFileTree
                    workspace={workspace}
                    expandedFolderPaths={expandedFolderPaths}
                    fileNameSearchQuery={fileNameSearchQuery}
                    fileContentSearchQuery={fileContentSearchQuery}
                    key={workspace.id}
                    onToggleFolder={(folderPath) =>
                      setExpandedFolderPaths((currentPaths) =>
                        toggleWorkspaceFolderPath(currentPaths, folderPath)
                      )
                    }
                    onOpenSourceFile={onOpenSourceFile}
                    onSwitchMainFile={onSwitchMainFile}
                    onContextMenu={(event, item) => {
                      event.preventDefault()
                      setRecentContextMenu(null)
                      setContextMenu({
                        x: event.clientX,
                        y: event.clientY,
                        item: { workspace, item }
                      })
                    }}
                  />
                ))
              : null
          )}
          {contextMenu ? (
            <WorkspaceTreeContextMenu
              menuRef={contextMenuRef}
              state={contextMenu}
              onClose={() => setContextMenu(null)}
              onRequestNameDialog={(request) => {
                setWorkspaceNameDialogRequest(request)
                setContextMenu(null)
              }}
              onRequestDelete={(request, name) => {
                setWorkspaceDeleteDialogRequest({ request, name })
                setContextMenu(null)
              }}
              onRevealWorkspacePath={onRevealWorkspacePath}
              onShowInfo={(item) => onShowWorkspacePathInfo(item.item.path)}
              onOpenPath={onOpenWorkspacePath}
              onCopyText={onCopyWorkspaceText}
              onSearch={(query) => {
                setWorkspaceSidebarView('files')
                setIsSearchOpen(true)
                setFileNameSearchQuery(query)
              }}
            />
          ) : null}
          {recentContextMenu ? (
            <WorkspaceRecentContextMenu
              menuRef={recentContextMenuRef}
              state={recentContextMenu}
              onClose={() => setRecentContextMenu(null)}
              onOpen={(entry) => {
                if (!entry.isActive) {
                  onOpenRecentEntry(entry)
                  setWorkspaceSidebarView(entry.kind === 'workspace' ? 'files' : 'workspaces')
                }
              }}
              onRequestRename={(entry) => {
                setWorkspaceNameDialogRequest({
                  kind: 'rename-recent',
                  entry,
                  initialName: entry.title,
                  submitLabel: 'Rename'
                })
                setRecentContextMenu(null)
              }}
              onRequestDelete={(entry) => setPendingDeleteRecentEntryId(entry.id)}
              onShowInfo={onShowWorkspacePathInfo}
              onOpenPath={onOpenWorkspacePath}
              onCopyText={onCopyWorkspaceText}
              onReveal={onRevealWorkspacePath}
            />
          ) : null}
          {workspaceNameDialogRequest ? (
            <WorkspaceNameDialog
              request={workspaceNameDialogRequest}
              onCancel={() => setWorkspaceNameDialogRequest(null)}
              onSubmit={(name) => {
                if (workspaceNameDialogRequest.kind === 'create-entry') {
                  onCreateWorkspaceEntry({ ...workspaceNameDialogRequest.request, name })
                } else if (workspaceNameDialogRequest.kind === 'rename-tree-entry') {
                  onRenameWorkspaceEntry({ ...workspaceNameDialogRequest.request, name })
                } else {
                  onRenameRecentEntry(workspaceNameDialogRequest.entry, name)
                }
                setWorkspaceNameDialogRequest(null)
              }}
            />
          ) : null}
          {workspaceDeleteDialogRequest ? (
            <WorkspaceDeleteDialog
              request={workspaceDeleteDialogRequest}
              onCancel={() => setWorkspaceDeleteDialogRequest(null)}
              onConfirm={() => {
                onDeleteWorkspaceEntry(workspaceDeleteDialogRequest.request)
                setWorkspaceDeleteDialogRequest(null)
              }}
            />
          ) : null}
          </div>
          {tooling ? <WorkspaceSidebarTools tooling={tooling} /> : null}
        </>
      )}
    </aside>
  )
}

function WorkspaceSidebarSearchField({
  value,
  autoFocus = false,
  testId,
  placeholder,
  onChange,
  onClose,
  onClear
}: {
  value: string
  autoFocus?: boolean
  testId: string
  placeholder: string
  onChange: (value: string) => void
  onClose: () => void
  onClear: () => void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div className="workspaceSidebarSearch">
      <IconSearch size={15} stroke={1.8} aria-hidden="true" />
      <input
        className="workspaceSidebarSearchInput"
        data-testid={testId}
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose()
        }}
      />
      {value ? (
        <button
          className="workspaceSidebarSearchClear"
          type="button"
          aria-label={t('workspace.clearSearch')}
          onClick={onClear}
        >
          <IconX size={13} stroke={2} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

function WorkspaceFileTree({
  workspace,
  expandedFolderPaths,
  fileNameSearchQuery,
  fileContentSearchQuery,
  onToggleFolder,
  onOpenSourceFile,
  onSwitchMainFile,
  onContextMenu
}: {
  workspace: WorkspaceSidebarWorkspace
  expandedFolderPaths: ReadonlySet<string>
  fileNameSearchQuery: string
  fileContentSearchQuery: string
  onToggleFolder: (folderPath: string) => void
  onOpenSourceFile: (filePath: string) => void
  onSwitchMainFile: (filePath: string) => void
  onContextMenu: (event: MouseEvent<HTMLElement>, item: WorkspaceSidebarTreeItem) => void
}): JSX.Element {
  const { t } = useI18n()
  const visibleTreeItems = createVisibleWorkspaceTreeItems({
    treeItems: workspace.treeItems,
    expandedFolderPaths,
    fileNameSearchQuery,
    fileContentSearchQuery
  })
  const activeTreeItemPath = createWorkspaceTreeActiveRepresentativePath(
    workspace,
    new Set(visibleTreeItems.map((item) => item.path))
  )

  return (
    <section
      className="workspaceGroup"
      data-workspace-kind={workspace.kind}
      data-active={workspace.isActive ? 'true' : 'false'}
      data-unsaved={workspace.hasUnsavedChanges ? 'true' : 'false'}
    >
      <div className="workspaceCurrentHeader workspaceGroupHeader">
        <span className="workspaceGroupTitle">
          <span className="workspaceCurrentTitle">{workspace.label}</span>
          {workspace.hasUnsavedChanges ? (
            <span className="workspaceUnsavedDot" aria-label={t('workspace.unsaved')} />
          ) : null}
        </span>
        <span className="workspaceGroupKind">{workspace.kind}</span>
      </div>
      <div
        className="workspaceGroupMeta"
        aria-label={createWorkspaceGroupMetaLabel(workspace.entryCount)}
      >
        <span>
          {workspace.entryCount} item{workspace.entryCount === 1 ? '' : 's'}
        </span>
      </div>
      <div className="workspaceFileTree">
        {visibleTreeItems.map((item) =>
          item.kind === 'folder' ? (
            <button
              className="workspaceFolderItem"
              data-active={activeTreeItemPath === item.path ? 'true' : 'false'}
              data-expanded={expandedFolderPaths.has(item.path) ? 'true' : 'false'}
              key={item.path}
              style={
                {
                  '--workspace-file-indent': `${item.depth * 14}px`
                } as CSSProperties
              }
              type="button"
              title={item.relativePath}
              onClick={() => onToggleFolder(item.path)}
              onContextMenu={(event) => onContextMenu(event, item)}
            >
              <span className="workspaceTreeIcon" aria-hidden="true">
                <IconChevronDown size={13} stroke={1.8} />
              </span>
              <span className="workspaceTreeIcon workspaceTreeIconFolder" aria-hidden="true">
                <IconFolder size={15} stroke={1.7} />
              </span>
              <span className="workspaceFileName">{item.name}</span>
            </button>
          ) : (
            <button
              className="workspaceFileButton"
              data-active={activeTreeItemPath === item.path ? 'true' : 'false'}
              data-main={item.isMain ? 'true' : 'false'}
              data-can-open-source={item.canOpenAsSource ? 'true' : 'false'}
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
                if (item.canOpenAsSource) {
                  onOpenSourceFile(item.path)
                }
              }}
              onDoubleClick={() => {
                if (item.canOpenAsMain) {
                  onSwitchMainFile(item.path)
                }
              }}
              onContextMenu={(event) => onContextMenu(event, item)}
            >
              <span
                className="workspaceTreeIcon workspaceTreeIconFile"
                data-workspace-file-icon={item.fileKind}
                aria-hidden="true"
              >
                {renderWorkspaceFileIcon(item)}
              </span>
              <span className="workspaceFileName">{item.name}</span>
              {item.isMain ? <span className="workspaceFileMain">main</span> : null}
            </button>
          )
        )}
      </div>
    </section>
  )
}

function WorkspaceRecentItem({
  entry,
  isPendingDelete,
  onCancelDelete,
  onConfirmDelete,
  onOpen,
  onRequestDelete,
  onContextMenu
}: {
  entry: WorkspaceSidebarRecentEntry
  isPendingDelete: boolean
  onCancelDelete: () => void
  onConfirmDelete: () => void
  onOpen: () => void
  onRequestDelete: () => void
  onContextMenu: (event: MouseEvent<HTMLElement>) => void
}): JSX.Element {
  const { t } = useI18n()
  const deleteCopy = createRecentDeleteCopy(entry)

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
        disabled={entry.isActive}
        type="button"
        title={entry.mainFilePath ?? entry.rootPath}
        onClick={onOpen}
      >
        <span className="workspaceRecentText">
          <span className="workspaceRecentHeading">
            <span className="workspaceRecentTitle">{entry.title}</span>
            <span className="workspaceRecentKind">{createRecentKindLabel(entry.kind, t)}</span>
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

function renderWorkspaceFileIcon(
  item: Extract<WorkspaceSidebarTreeItem, { kind: 'file' }>
): JSX.Element {
  const FileIcon = createWorkspaceFileIcon(item.fileKind)
  return <FileIcon size={15} stroke={1.65} />
}

function createWorkspaceFileIcon(
  kind: Extract<WorkspaceSidebarTreeItem, { kind: 'file' }>['fileKind']
): Icon {
  if (kind === 'typst') {
    return IconFileTypography
  }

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

function filterWorkspaceRecentEntries(
  entries: WorkspaceSidebarRecentEntry[],
  query: string
): WorkspaceSidebarRecentEntry[] {
  const normalizedQuery = normalizeWorkspaceSearchQuery(query)
  if (!normalizedQuery) {
    return entries
  }

  return entries.filter((entry) =>
    [
      entry.title,
      entry.label,
      entry.pathSummary,
      entry.contentSummary,
      entry.subtitle,
      createRecentKindLabel(entry.kind)
    ].some((value) => normalizeWorkspaceSearchQuery(value ?? '').includes(normalizedQuery))
  )
}

function createVisibleWorkspaceTreeItems({
  treeItems,
  expandedFolderPaths,
  fileNameSearchQuery,
  fileContentSearchQuery
}: {
  treeItems: WorkspaceSidebarTreeItem[]
  expandedFolderPaths: ReadonlySet<string>
  fileNameSearchQuery: string
  fileContentSearchQuery: string
}): WorkspaceSidebarTreeItem[] {
  const normalizedFileNameQuery = normalizeWorkspaceSearchQuery(fileNameSearchQuery)
  const normalizedFileContentQuery = normalizeWorkspaceSearchQuery(fileContentSearchQuery)
  if (normalizedFileNameQuery || normalizedFileContentQuery) {
    const visibleFolderPaths = new Set<string>()
    const matchingItemPaths = new Set<string>()
    for (const item of treeItems) {
      if (!doesWorkspaceTreeItemMatchSearch(item, {
        normalizedFileNameQuery,
        normalizedFileContentQuery
      })) {
        continue
      }

      matchingItemPaths.add(item.path)
      for (const ancestor of createWorkspaceTreeAncestorRelativePaths(item.relativePath)) {
        const folder = treeItems.find(
          (candidate) => candidate.kind === 'folder' && candidate.relativePath === ancestor
        )
        if (folder) {
          visibleFolderPaths.add(folder.path)
        }
      }
    }

    return treeItems.filter((item) =>
      item.kind === 'folder'
        ? visibleFolderPaths.has(item.path) || matchingItemPaths.has(item.path)
        : matchingItemPaths.has(item.path)
    )
  }

  return treeItems.filter((item) =>
    isWorkspaceTreeItemVisibleByExpandedFolders(item, treeItems, expandedFolderPaths)
  )
}

function doesWorkspaceTreeItemMatchSearch(
  item: WorkspaceSidebarTreeItem,
  {
    normalizedFileNameQuery,
    normalizedFileContentQuery
  }: {
    normalizedFileNameQuery: string
    normalizedFileContentQuery: string
  }
): boolean {
  const matchesName =
    !normalizedFileNameQuery ||
    normalizeWorkspaceSearchQuery(item.name).includes(normalizedFileNameQuery) ||
    normalizeWorkspaceSearchQuery(item.relativePath).includes(normalizedFileNameQuery)
  const matchesContent =
    !normalizedFileContentQuery ||
    (
      item.kind === 'file' &&
      normalizeWorkspaceSearchQuery(item.searchContent ?? '').includes(
        normalizedFileContentQuery
      )
    )
  return matchesName && matchesContent
}

function isWorkspaceTreeItemVisibleByExpandedFolders(
  item: WorkspaceSidebarTreeItem,
  treeItems: WorkspaceSidebarTreeItem[],
  expandedFolderPaths: ReadonlySet<string>
): boolean {
  for (const ancestor of createWorkspaceTreeAncestorRelativePaths(item.relativePath)) {
    const folder = treeItems.find(
      (candidate) => candidate.kind === 'folder' && candidate.relativePath === ancestor
    )
    if (folder && !expandedFolderPaths.has(folder.path)) {
      return false
    }
  }

  return true
}

function toggleWorkspaceFolderPath(
  currentPaths: ReadonlySet<string>,
  folderPath: string
): ReadonlySet<string> {
  const nextPaths = new Set(currentPaths)
  if (nextPaths.has(folderPath)) {
    nextPaths.delete(folderPath)
  } else {
    nextPaths.add(folderPath)
  }
  return nextPaths
}

function normalizeWorkspaceSearchQuery(value: string): string {
  return value.trim().toLowerCase()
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

function createWorkspaceSidebarTitle(
  view: WorkspaceSidebarView,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (view === 'files') {
    return t('workspace.files')
  }

  return t('workspace.workspaces')
}

function createNextWorkspaceSidebarView(
  currentView: WorkspaceSidebarView,
  { canShowFiles }: { canShowFiles: boolean }
): WorkspaceSidebarView {
  if (currentView === 'workspaces') {
    return canShowFiles ? 'files' : 'workspaces'
  }

  return 'workspaces'
}

function createWorkspaceSidebarViewIcon(view: WorkspaceSidebarView): typeof IconHistory {
  if (view === 'files') {
    return IconListTree
  }

  return IconHistory
}

function createWorkspaceGroupMetaLabel(entryCount: number): string {
  return `${entryCount} workspace item${entryCount === 1 ? '' : 's'}`
}

function createRecentKindLabel(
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
