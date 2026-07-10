import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, JSX, MouseEvent, RefObject } from 'react'
import {
  IconBook,
  IconChevronDown,
  IconCopy,
  IconDatabase,
  IconExternalLink,
  IconFile,
  IconFileDescription,
  IconFilePlus,
  IconFileTypography,
  IconFolder,
  IconFolderPlus,
  IconHistory,
  IconInfoCircle,
  IconListTree,
  IconPencil,
  IconPhoto,
  IconPlus,
  IconSearch,
  IconTrash,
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

type WorkspaceSidebarView = 'workspaces' | 'files'

export function WorkspaceSidebar({
  model,
  onRequestOpenItem,
  onCreateDraft,
  onOpenRecentEntry,
  onDeleteRecentEntry,
  onOpenSourceFile,
  onSwitchMainFile,
  onCreateWorkspaceEntry = () => undefined,
  onRenameWorkspaceEntry = () => undefined,
  onDeleteWorkspaceEntry = () => undefined,
  onRevealWorkspacePath = () => undefined,
  onShowWorkspacePathInfo = () => undefined,
  onOpenWorkspacePath = () => undefined,
  onCopyWorkspaceText = () => undefined
}: {
  model: WorkspaceSidebarModel
  onRequestOpenItem: () => Promise<'file' | 'workspace' | null>
  onCreateDraft: () => void
  onOpenRecentEntry: (entry: WorkspaceSidebarRecentEntry) => void
  onDeleteRecentEntry: (entry: WorkspaceSidebarRecentEntry) => void
  onOpenSourceFile: (filePath: string) => void
  onSwitchMainFile: (filePath: string) => void
  onCreateWorkspaceEntry?: (request: WorkspaceCreateEntryRequest) => void
  onRenameWorkspaceEntry?: (request: WorkspaceRenameEntryRequest) => void
  onDeleteWorkspaceEntry?: (request: WorkspaceDeleteEntryRequest) => void
  onRevealWorkspacePath?: (path: string) => void
  onShowWorkspacePathInfo?: (path: string) => void
  onOpenWorkspacePath?: (path: string) => void
  onCopyWorkspaceText?: (text: string) => void
}): JSX.Element {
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
  const [fileTreeSearchQuery, setFileTreeSearchQuery] = useState('')
  const [expandedFolderPaths, setExpandedFolderPaths] = useState<ReadonlySet<string>>(
    () => new Set()
  )
  const [contextMenu, setContextMenu] = useState<WorkspaceContextMenuState | null>(null)
  const contextMenuRef = useRef<HTMLDivElement | null>(null)
  const ViewIcon = createWorkspaceSidebarViewIcon(workspaceSidebarView)
  const currentSearchQuery =
    workspaceSidebarView === 'workspaces' ? workspaceSearchQuery : fileTreeSearchQuery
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
    setExpandedFolderPaths(new Set())
  }, [activeRecentEntry?.rootPath])

  useEffect(() => {
    setExpandedFolderPaths((currentPaths) =>
      revealActiveWorkspaceFileAncestors(currentPaths, activeWorkspaces)
    )
  }, [activeFileExpansionKey])

  useEffect(() => {
    if (!contextMenu) {
      return
    }

    const closeOnOutsidePointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (target instanceof Node && contextMenuRef.current?.contains(target)) {
        return
      }
      setContextMenu(null)
    }
    const closeOnWindowBlur = (): void => setContextMenu(null)
    window.addEventListener('pointerdown', closeOnOutsidePointerDown, true)
    window.addEventListener('blur', closeOnWindowBlur)
    return () => {
      window.removeEventListener('pointerdown', closeOnOutsidePointerDown, true)
      window.removeEventListener('blur', closeOnWindowBlur)
    }
  }, [contextMenu])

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
            <button
              className="workspaceSidebarChromeIcon"
              data-sidebar-icon="search"
              data-search-open={isSearchOpen ? 'true' : 'false'}
              type="button"
              title={`Search ${createWorkspaceSidebarTitle(workspaceSidebarView)}`}
              aria-label={`Search ${createWorkspaceSidebarTitle(workspaceSidebarView)}`}
              onClick={() => setIsSearchOpen((isOpen) => !isOpen)}
            >
              <IconSearch size={16} stroke={1.8} />
            </button>
          </div>
          {isSearchOpen ? (
            <div className="workspaceSidebarSearch">
              <IconSearch size={15} stroke={1.8} aria-hidden="true" />
              <input
                className="workspaceSidebarSearchInput"
                data-testid={
                  workspaceSidebarView === 'workspaces'
                    ? 'workspace-search-input'
                    : 'file-tree-search-input'
                }
                value={currentSearchQuery}
                autoFocus
                placeholder={`Search ${createWorkspaceSidebarTitle(workspaceSidebarView)}`}
                onChange={(event) => {
                  if (workspaceSidebarView === 'workspaces') {
                    setWorkspaceSearchQuery(event.currentTarget.value)
                  } else {
                    setFileTreeSearchQuery(event.currentTarget.value)
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setIsSearchOpen(false)
                  }
                }}
              />
              {currentSearchQuery ? (
                <button
                  className="workspaceSidebarSearchClear"
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    if (workspaceSidebarView === 'workspaces') {
                      setWorkspaceSearchQuery('')
                    } else {
                      setFileTreeSearchQuery('')
                    }
                  }}
                >
                  <IconX size={13} stroke={2} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ) : null}
          {workspaceSidebarView === 'workspaces' ? (
            <section className="workspaceSidebarRecent" aria-label="Recent workspaces">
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
          ) : (
            canShowFiles
              ? activeWorkspaces.map((workspace) => (
                  <WorkspaceFileTree
                    workspace={workspace}
                    expandedFolderPaths={expandedFolderPaths}
                    fileTreeSearchQuery={fileTreeSearchQuery}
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
              onCreateWorkspaceEntry={onCreateWorkspaceEntry}
              onRenameWorkspaceEntry={onRenameWorkspaceEntry}
              onDeleteWorkspaceEntry={onDeleteWorkspaceEntry}
              onRevealWorkspacePath={onRevealWorkspacePath}
              onShowInfo={(item) => onShowWorkspacePathInfo(item.item.path)}
              onOpenPath={onOpenWorkspacePath}
              onCopyText={onCopyWorkspaceText}
              onSearch={(query) => {
                setWorkspaceSidebarView('files')
                setIsSearchOpen(true)
                setFileTreeSearchQuery(query)
              }}
            />
          ) : null}
        </div>
      )}
    </aside>
  )
}

interface WorkspaceTreeContextItem {
  workspace: WorkspaceSidebarWorkspace
  item: WorkspaceSidebarTreeItem
}

interface WorkspaceContextMenuState {
  x: number
  y: number
  item: WorkspaceTreeContextItem
}

function WorkspaceFileTree({
  workspace,
  expandedFolderPaths,
  fileTreeSearchQuery,
  onToggleFolder,
  onOpenSourceFile,
  onSwitchMainFile,
  onContextMenu
}: {
  workspace: WorkspaceSidebarWorkspace
  expandedFolderPaths: ReadonlySet<string>
  fileTreeSearchQuery: string
  onToggleFolder: (folderPath: string) => void
  onOpenSourceFile: (filePath: string) => void
  onSwitchMainFile: (filePath: string) => void
  onContextMenu: (event: MouseEvent<HTMLElement>, item: WorkspaceSidebarTreeItem) => void
}): JSX.Element {
  const visibleTreeItems = createVisibleWorkspaceTreeItems({
    treeItems: workspace.treeItems,
    expandedFolderPaths,
    searchQuery: fileTreeSearchQuery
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
            <span className="workspaceUnsavedDot" aria-label="Unsaved changes" />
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

function WorkspaceTreeContextMenu({
  menuRef,
  state,
  onClose,
  onCreateWorkspaceEntry,
  onRenameWorkspaceEntry,
  onDeleteWorkspaceEntry,
  onRevealWorkspacePath,
  onShowInfo,
  onOpenPath,
  onCopyText,
  onSearch
}: {
  menuRef: RefObject<HTMLDivElement | null>
  state: WorkspaceContextMenuState
  onClose: () => void
  onCreateWorkspaceEntry: (request: WorkspaceCreateEntryRequest) => void
  onRenameWorkspaceEntry: (request: WorkspaceRenameEntryRequest) => void
  onDeleteWorkspaceEntry: (request: WorkspaceDeleteEntryRequest) => void
  onRevealWorkspacePath: (path: string) => void
  onShowInfo: (item: WorkspaceTreeContextItem) => void
  onOpenPath: (path: string) => void
  onCopyText: (text: string) => void
  onSearch: (query: string) => void
}): JSX.Element {
  const { workspace, item } = state.item
  const currentMainFilePath = workspace.mainFilePath
  const createRequestBase = { rootPath: workspace.rootPath, currentMainFilePath }

  return (
    <div
      ref={menuRef}
      className="workspaceContextMenu"
      role="menu"
      style={{ left: state.x, top: state.y }}
      onClick={(event) => event.stopPropagation()}
    >
      <WorkspaceContextMenuButton
        icon={<IconFilePlus size={15} stroke={1.8} />}
        label="New file"
        onClick={() => {
          const name = window.prompt('New file name')
          if (name) {
            onCreateWorkspaceEntry({
              ...createRequestBase,
              parentPath: createWorkspaceContextParentPath(item),
              name,
              kind: 'file'
            })
          }
          onClose()
        }}
      />
      <WorkspaceContextMenuButton
        icon={<IconFolderPlus size={15} stroke={1.8} />}
        label="New folder"
        onClick={() => {
          const name = window.prompt('New folder name')
          if (name) {
            onCreateWorkspaceEntry({
              ...createRequestBase,
              parentPath: createWorkspaceContextParentPath(item),
              name,
              kind: 'folder'
            })
          }
          onClose()
        }}
      />
      <WorkspaceContextMenuButton
        icon={<IconSearch size={15} stroke={1.8} />}
        label="Search"
        onClick={() => {
          onSearch(item.kind === 'folder' ? item.relativePath : item.name)
          onClose()
        }}
      />
      <WorkspaceContextMenuSeparator />
      <WorkspaceContextMenuButton
        icon={<IconPencil size={15} stroke={1.8} />}
        label="Rename"
        onClick={() => {
          const name = window.prompt('Rename to', item.name)
          if (name && name !== item.name) {
            onRenameWorkspaceEntry({
              ...createRequestBase,
              path: item.path,
              name
            })
          }
          onClose()
        }}
      />
      <WorkspaceContextMenuButton
        icon={<IconInfoCircle size={15} stroke={1.8} />}
        label="Show info"
        onClick={() => {
          onShowInfo(state.item)
          onClose()
        }}
      />
      <WorkspaceContextMenuButton
        icon={<IconExternalLink size={15} stroke={1.8} />}
        label="Open with default application"
        onClick={() => {
          onOpenPath(item.path)
          onClose()
        }}
      />
      <WorkspaceContextMenuButton
        icon={<IconTrash size={15} stroke={1.8} />}
        label="Delete"
        destructive
        onClick={() => {
          if (window.confirm(`Delete "${item.name}"?`)) {
            onDeleteWorkspaceEntry({
              ...createRequestBase,
              path: item.path
            })
          }
          onClose()
        }}
      />
      <WorkspaceContextMenuSeparator />
      <WorkspaceContextMenuButton
        icon={<IconCopy size={15} stroke={1.8} />}
        label="Copy full path"
        onClick={() => {
          onCopyText(item.path)
          onClose()
        }}
      />
      <WorkspaceContextMenuButton
        icon={<IconCopy size={15} stroke={1.8} />}
        label="Copy relative path"
        onClick={() => {
          onCopyText(item.relativePath)
          onClose()
        }}
      />
      <WorkspaceContextMenuButton
        icon={<IconExternalLink size={15} stroke={1.8} />}
        label="Reveal in File Manager"
        onClick={() => {
          onRevealWorkspacePath(item.path)
          onClose()
        }}
      />
    </div>
  )
}

function WorkspaceContextMenuButton({
  icon,
  label,
  destructive = false,
  onClick
}: {
  icon: JSX.Element
  label: string
  destructive?: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      className="workspaceContextMenuButton"
      data-destructive={destructive ? 'true' : 'false'}
      role="menuitem"
      type="button"
      onClick={onClick}
    >
      <span className="workspaceContextMenuIcon" aria-hidden="true">
        {icon}
      </span>
      <span>{label}</span>
    </button>
  )
}

function WorkspaceContextMenuSeparator(): JSX.Element {
  return <div className="workspaceContextMenuSeparator" role="separator" />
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
  searchQuery
}: {
  treeItems: WorkspaceSidebarTreeItem[]
  expandedFolderPaths: ReadonlySet<string>
  searchQuery: string
}): WorkspaceSidebarTreeItem[] {
  const normalizedQuery = normalizeWorkspaceSearchQuery(searchQuery)
  if (normalizedQuery) {
    const visibleFolderPaths = new Set<string>()
    const matchingItemPaths = new Set<string>()
    for (const item of treeItems) {
      if (!doesWorkspaceTreeItemMatchSearch(item, normalizedQuery)) {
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
  normalizedQuery: string
): boolean {
  return (
    normalizeWorkspaceSearchQuery(item.name).includes(normalizedQuery) ||
    normalizeWorkspaceSearchQuery(item.relativePath).includes(normalizedQuery)
  )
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

function createWorkspaceContextParentPath(item: WorkspaceSidebarTreeItem): string {
  if (item.kind === 'folder') {
    return item.path
  }

  return dirname(item.path)
}

function normalizeWorkspaceSearchQuery(value: string): string {
  return value.trim().toLocaleLowerCase()
}

function normalizeWorkspacePath(path: string): string {
  return path.replace(/\\/g, '/')
}

function dirname(path: string): string {
  const normalizedPath = normalizeWorkspacePath(path).replace(/\/+$/u, '')
  const slashIndex = normalizedPath.lastIndexOf('/')
  return slashIndex <= 0 ? '/' : normalizedPath.slice(0, slashIndex)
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

  return 'Workspaces'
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

function createRecentKindLabel(kind: WorkspaceSidebarRecentEntry['kind']): string {
  if (kind === 'workspace') {
    return 'Folder'
  }

  if (kind === 'file') {
    return 'File'
  }

  return 'Draft'
}
