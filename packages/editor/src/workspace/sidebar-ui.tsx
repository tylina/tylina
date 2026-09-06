import { useEffect, useMemo, useRef, useState } from 'react'
import type { JSX, MouseEvent } from 'react'
import IconFileText from '@tabler/icons-react/dist/esm/icons/IconFileText.mjs'
import IconFolder from '@tabler/icons-react/dist/esm/icons/IconFolder.mjs'
import IconHistory from '@tabler/icons-react/dist/esm/icons/IconHistory.mjs'
import IconListTree from '@tabler/icons-react/dist/esm/icons/IconListTree.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconTemplate from '@tabler/icons-react/dist/esm/icons/IconTemplate.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import type {
  WorkspaceSidebarModel,
  WorkspaceSidebarRecentEntry
} from './ui-model'
import {
  WorkspaceDeleteDialog,
  WorkspaceContextMenuButton,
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
  revealActiveWorkspaceFileAncestors,
  revealWorkspaceFileAncestors
} from './tree-expansion'
import type {
  WorkspaceCreateEntryRequest,
  WorkspaceDeleteEntryRequest,
  WorkspaceImportEntriesRequest,
  WorkspaceImportFilesRequest,
  WorkspaceMoveEntryRequest,
  WorkspacePathActionRequest,
  WorkspaceRenameEntryRequest
} from '@tylina/editor-host/workspace-persistence'
import {
  WorkspaceSidebarTools,
  type WorkspaceSidebarTooling
} from './sidebar-tools'
import { useI18n } from '../app/locale'
import { useEditorHost } from '../app/editor-host'
import { WorkspaceFileTree } from './file-tree'
import type { WorkspaceTreeEditRequest } from './file-tree-model'
import { WorkspaceSidebarResizeHandle } from './sidebar-resize-handle'
import type { SlidesSidebarModel } from '../document/slides-sidebar'
import type { OutlineSidebarView } from './outline-view-preference'

type WorkspaceSidebarView = 'workspaces' | 'files'
export interface WorkspaceSidebarFileRevealRequest {
  id: number
  path: string
}
interface WorkspaceOpenMenuState {
  x: number
  y: number
}

export function WorkspaceSidebar({
  model,
  onRequestOpenItem,
  onCreateDraft,
  onOpenTemplateGallery = () => undefined,
  onOpenRecentEntry,
  onDeleteRecentEntry,
  onRenameRecentEntry = () => undefined,
  isSourceVisible = false,
  onOpenSourceFile,
  onSwitchMainFile,
  onToggleMainFile = onSwitchMainFile,
  onToggleDocumentFileInvisible = () => undefined,
  onToggleDocumentFileFocus = () => undefined,
  onCreateWorkspaceEntry = () => undefined,
  onRenameWorkspaceEntry = () => undefined,
  onMoveWorkspaceEntry = () => undefined,
  onImportWorkspaceEntries = () => undefined,
  onImportWorkspaceFiles,
  onDeleteWorkspaceEntry = () => undefined,
  resolveDroppedFilePath,
  resolveFileSearchContent,
  onRevealWorkspacePath,
  onShowWorkspacePathInfo = () => undefined,
  onOpenWorkspacePath = () => undefined,
  onCopyWorkspacePath = () => undefined,
  onCopyWorkspaceText = () => undefined,
  fileRevealRequest = null,
  nodesOpenRequestId = 0,
  tooling,
  slides,
  outlineView,
  onOutlineViewChange
}: {
  model: WorkspaceSidebarModel
  onRequestOpenItem: (kind: 'file' | 'workspace') => Promise<'file' | 'workspace' | null>
  onCreateDraft: () => void
  onOpenTemplateGallery?: () => void
  onOpenRecentEntry: (entry: WorkspaceSidebarRecentEntry) => void
  onDeleteRecentEntry: (entry: WorkspaceSidebarRecentEntry) => void
  onRenameRecentEntry?: (entry: WorkspaceSidebarRecentEntry, name: string) => void
  isSourceVisible?: boolean
  onOpenSourceFile: (filePath: string) => void
  onSwitchMainFile: (filePath: string) => void
  onToggleMainFile?: (filePath: string) => void
  onToggleDocumentFileInvisible?: (filePath: string) => void
  onToggleDocumentFileFocus?: (filePath: string) => void
  onCreateWorkspaceEntry?: (request: WorkspaceCreateEntryRequest) => void
  onRenameWorkspaceEntry?: (request: WorkspaceRenameEntryRequest) => void
  onMoveWorkspaceEntry?: (request: WorkspaceMoveEntryRequest) => void
  onImportWorkspaceEntries?: (request: WorkspaceImportEntriesRequest) => void
  onDeleteWorkspaceEntry?: (request: WorkspaceDeleteEntryRequest) => void
  onImportWorkspaceFiles?: (request: WorkspaceImportFilesRequest) => void
  resolveDroppedFilePath?: (file: File) => string
  resolveFileSearchContent?: (
    workspaceRootPath: string,
    filePath: string
  ) => string | undefined
  onRevealWorkspacePath?: (request: WorkspacePathActionRequest) => void
  onShowWorkspacePathInfo?: (request: WorkspacePathActionRequest) => void
  onOpenWorkspacePath?: (request: WorkspacePathActionRequest) => void
  onCopyWorkspacePath?: (request: WorkspacePathActionRequest) => void
  onCopyWorkspaceText?: (text: string) => void
  fileRevealRequest?: WorkspaceSidebarFileRevealRequest | null
  nodesOpenRequestId?: number
  tooling?: WorkspaceSidebarTooling
  slides?: SlidesSidebarModel
  outlineView?: OutlineSidebarView
  onOutlineViewChange?: (view: OutlineSidebarView) => void
}): JSX.Element {
  const { t } = useI18n()
  const activeWorkspaces = useMemo(
    () => model.workspaces.filter((workspace) => workspace.isActive),
    [model.workspaces]
  )
  const activeRecentEntry = useMemo(
    () => model.recentEntries.find((entry) => entry.isActive),
    [model.recentEntries]
  )
  const canShowFiles = activeWorkspaces.length > 0
  const host = useEditorHost()
  const workspaceNavigation = host?.workspaceNavigation !== false
  const [gitOpenRequestId, setGitOpenRequestId] = useState(0)
  useEffect(() => host?.workspaceGit?.onShow(() => setGitOpenRequestId((value) => value + 1)), [host?.workspaceGit])
  const shouldAutoShowFiles =
    !workspaceNavigation || (canShowFiles && activeRecentEntry?.kind === 'workspace')
  const [workspaceSidebarView, setWorkspaceSidebarView] =
    useState<WorkspaceSidebarView>(() =>
      shouldAutoShowFiles ? 'files' : 'workspaces'
    )
  const [isWorkspaceSidebarChromeRevealed, setIsWorkspaceSidebarChromeRevealed] =
    useState(false)
  const [isWorkspaceSidebarToolDockRevealed, setIsWorkspaceSidebarToolDockRevealed] =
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
  const handledFileRevealRequestIdRef = useRef(0)
  const [recentContextMenu, setRecentContextMenu] =
    useState<WorkspaceRecentContextMenuState | null>(null)
  const recentContextMenuRef = useRef<HTMLDivElement | null>(null)
  const [openMenu, setOpenMenu] = useState<WorkspaceOpenMenuState | null>(null)
  const openMenuRef = useRef<HTMLDivElement | null>(null)
  const [createMenu, setCreateMenu] = useState<WorkspaceOpenMenuState | null>(null)
  const createMenuRef = useRef<HTMLDivElement | null>(null)
  const [workspaceNameDialogRequest, setWorkspaceNameDialogRequest] =
    useState<WorkspaceNameDialogRequest | null>(null)
  const [workspaceTreeEditRequest, setWorkspaceTreeEditRequest] =
    useState<WorkspaceTreeEditRequest | null>(null)
  const [workspaceDeleteDialogRequest, setWorkspaceDeleteDialogRequest] =
    useState<WorkspaceDeleteDialogRequest | null>(null)
  const forwardedNodesOpenRequestId = model.isCollapsed ? 0 : nodesOpenRequestId
  const ViewIcon = createWorkspaceSidebarViewIcon(workspaceSidebarView)
  const filteredRecentEntries = useMemo(
    () => filterWorkspaceRecentEntries(model.recentEntries, workspaceSearchQuery),
    [model.recentEntries, workspaceSearchQuery]
  )
  const activeFileExpansionKey = useMemo(
    () => createActiveWorkspaceFileExpansionKey(activeWorkspaces),
    [activeWorkspaces]
  )

  useEffect(() => {
    if (!workspaceNavigation || (activeRecentEntry?.kind === 'workspace' && canShowFiles)) {
      setWorkspaceSidebarView('files')
      return
    }

    setWorkspaceSidebarView('workspaces')
  }, [activeRecentEntry?.id, activeRecentEntry?.kind, canShowFiles, workspaceNavigation])

  useEffect(() => {
    setContextMenu(null)
    setRecentContextMenu(null)
    setOpenMenu(null)
    setCreateMenu(null)
    setWorkspaceNameDialogRequest(null)
    setWorkspaceTreeEditRequest(null)
    setWorkspaceDeleteDialogRequest(null)
    setExpandedFolderPaths(new Set())
  }, [activeRecentEntry?.rootPath])

  useEffect(() => {
    setExpandedFolderPaths((currentPaths) =>
      revealActiveWorkspaceFileAncestors(currentPaths, activeWorkspaces)
    )
  }, [activeFileExpansionKey])

  useEffect(() => {
    if (
      !fileRevealRequest ||
      handledFileRevealRequestIdRef.current === fileRevealRequest.id
    ) return
    const workspace = activeWorkspaces.find((candidate) =>
      candidate.treeItems.some(
        (item) => item.kind === 'file' && item.path === fileRevealRequest.path
      )
    )
    if (!workspace) return
    handledFileRevealRequestIdRef.current = fileRevealRequest.id
    setWorkspaceSidebarView('files')
    setExpandedFolderPaths((currentPaths) =>
      revealWorkspaceFileAncestors(
        currentPaths,
        workspace,
        fileRevealRequest.path
      )
    )
  }, [activeWorkspaces, fileRevealRequest])

  useEffect(() => {
    if (!contextMenu && !recentContextMenu && !openMenu && !createMenu) {
      return
    }

    const closeOnOutsidePointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (
        target instanceof Node &&
        (
          contextMenuRef.current?.contains(target) ||
          recentContextMenuRef.current?.contains(target) ||
          openMenuRef.current?.contains(target) ||
          createMenuRef.current?.contains(target)
        )
      ) {
        return
      }
      setContextMenu(null)
      setRecentContextMenu(null)
      setOpenMenu(null)
      setCreateMenu(null)
    }
    const closeOnWindowBlur = (): void => {
      setContextMenu(null)
      setRecentContextMenu(null)
      setOpenMenu(null)
      setCreateMenu(null)
    }
    window.addEventListener('pointerdown', closeOnOutsidePointerDown, true)
    window.addEventListener('blur', closeOnWindowBlur)
    return () => {
      window.removeEventListener('pointerdown', closeOnOutsidePointerDown, true)
      window.removeEventListener('blur', closeOnWindowBlur)
    }
  }, [contextMenu, createMenu, openMenu, recentContextMenu])

  return (
    <aside
      className="workspaceSidebar"
      data-testid="workspace-sidebar"
      data-collapsed={model.isCollapsed ? 'true' : 'false'}
      data-chrome-revealed={isWorkspaceSidebarChromeRevealed ? 'true' : 'false'}
      data-tool-dock-revealed={isWorkspaceSidebarToolDockRevealed ? 'true' : 'false'}
      aria-label={createWorkspaceSidebarTitle(workspaceSidebarView, t)}
      onPointerMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        setIsWorkspaceSidebarChromeRevealed(
          isPointerNearWorkspaceSidebarChrome(rect, event.clientX, event.clientY)
        )
        setIsWorkspaceSidebarToolDockRevealed(
          isPointerNearWorkspaceSidebarToolDock(rect, event.clientX, event.clientY)
        )
      }}
      onPointerLeave={() => {
        setIsWorkspaceSidebarChromeRevealed(false)
        setIsWorkspaceSidebarToolDockRevealed(false)
      }}
    >
      {model.isCollapsed ? null : (
        <>
          <div className="workspaceSidebarBody" data-sidebar-view={workspaceSidebarView}>
          <div className="workspaceSidebarHeader">
            <button
              className="workspaceSidebarViewToggle"
              data-sidebar-view-toggle
              type="button"
              title={createWorkspaceSidebarTitle(workspaceSidebarView, t)}
              aria-label={createWorkspaceSidebarTitle(workspaceSidebarView, t)}
              disabled={!workspaceNavigation}
              onClick={() =>
                setWorkspaceSidebarView((currentView) => {
                  return createNextWorkspaceSidebarView(currentView, { canShowFiles })
                })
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
                <div className="workspaceRecentCreateSlot" aria-label={t('workspace.create')}>
                  <button
                    className="workspaceRecentCreateIconButton"
                    data-workspace-action="new-draft"
                    type="button"
                    title={t('workspace.create')}
                    aria-label={t('workspace.create')}
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect()
                      setPendingDeleteRecentEntryId(null)
                      setContextMenu(null)
                      setRecentContextMenu(null)
                      setOpenMenu(null)
                      setCreateMenu((current) => current
                        ? null
                        : {
                            x: Math.max(8, rect.left),
                            y: Math.max(8, rect.top - 76)
                          })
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
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect()
                      setContextMenu(null)
                      setRecentContextMenu(null)
                      setCreateMenu(null)
                      setOpenMenu((current) => current
                        ? null
                        : {
                            x: Math.max(8, rect.left),
                            y: Math.max(8, rect.top - 76)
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
                    canMutateEntries={activeRecentEntry?.kind !== 'file'}
                    expandedFolderPaths={expandedFolderPaths}
                    fileNameSearchQuery={fileNameSearchQuery}
                    fileContentSearchQuery={fileContentSearchQuery}
                    editRequest={workspaceTreeEditRequest}
                    key={workspace.id}
                    onToggleFolder={(folderPath) =>
                      setExpandedFolderPaths((currentPaths) =>
                        toggleWorkspaceFolderPath(currentPaths, folderPath)
                      )
                    }
                    isSourceVisible={isSourceVisible}
                    onOpenSourceFile={onOpenSourceFile}
                    onSwitchMainFile={onSwitchMainFile}
                    onRequestEdit={(request) => {
                      if (request.kind !== 'rename' && request.parentPath !== workspace.rootPath) {
                        setExpandedFolderPaths((paths) => new Set(paths).add(request.parentPath))
                      }
                      setWorkspaceTreeEditRequest(request)
                    }}
                    onCancelEdit={() => setWorkspaceTreeEditRequest(null)}
                    onCreateWorkspaceEntry={onCreateWorkspaceEntry}
                    onRenameWorkspaceEntry={onRenameWorkspaceEntry}
                    onMoveWorkspaceEntry={onMoveWorkspaceEntry}
                    onImportWorkspaceEntries={onImportWorkspaceEntries}
                    onImportWorkspaceFiles={onImportWorkspaceFiles}
                    resolveDroppedFilePath={resolveDroppedFilePath}
                    resolveFileSearchContent={resolveFileSearchContent}
                    revealedFilePath={
                      fileRevealRequest &&
                      workspace.treeItems.some(
                        (item) =>
                          item.kind === 'file' &&
                          item.path === fileRevealRequest.path
                      )
                        ? fileRevealRequest.path
                        : null
                    }
                    revealRequestId={fileRevealRequest?.id ?? 0}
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
              canMutateEntries={activeRecentEntry?.kind !== 'file'}
              onClose={() => setContextMenu(null)}
              onRequestTreeEdit={(request) => {
                if (request.kind !== 'rename' && request.parentPath !== contextMenu.item.workspace.rootPath) {
                  setExpandedFolderPaths((paths) => new Set(paths).add(request.parentPath))
                }
                setWorkspaceTreeEditRequest(request)
                setContextMenu(null)
              }}
              onRequestDelete={(request, name) => {
                setWorkspaceDeleteDialogRequest({ request, name })
                setContextMenu(null)
              }}
              onRevealWorkspacePath={onRevealWorkspacePath}
              onShowInfo={onShowWorkspacePathInfo}
              onOpenPath={onOpenWorkspacePath}
              onCopyPath={onCopyWorkspacePath}
              onCopyText={onCopyWorkspaceText}
              onSearch={(query) => {
                setWorkspaceSidebarView('files')
                setIsSearchOpen(true)
                setFileNameSearchQuery(query)
              }}
              onToggleMainFile={onToggleMainFile}
              onToggleDocumentFileInvisible={onToggleDocumentFileInvisible}
              onToggleDocumentFileFocus={onToggleDocumentFileFocus}
            />
          ) : null}
          {openMenu ? (
            <div
              ref={openMenuRef}
              className="workspaceContextMenu"
              data-workspace-open-menu
              role="menu"
              style={{ left: openMenu.x, top: openMenu.y }}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setOpenMenu(null)
              }}
            >
              <WorkspaceContextMenuButton
                icon={<IconFileText size={15} stroke={1.8} />}
                label={t('workspace.openFile')}
                onClick={() => {
                  setOpenMenu(null)
                  void onRequestOpenItem('file')
                }}
              />
              <WorkspaceContextMenuButton
                icon={<IconFolder size={15} stroke={1.8} />}
                label={t('workspace.openFolder')}
                onClick={() => {
                  setOpenMenu(null)
                  void onRequestOpenItem('workspace').then((kind) => {
                    if (kind === 'workspace') setWorkspaceSidebarView('files')
                  })
                }}
              />
            </div>
          ) : null}
          {createMenu ? (
            <div
              ref={createMenuRef}
              className="workspaceContextMenu"
              data-workspace-create-menu
              role="menu"
              style={{ left: createMenu.x, top: createMenu.y }}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setCreateMenu(null)
              }}
            >
              <WorkspaceContextMenuButton
                icon={<IconFileText size={15} stroke={1.8} />}
                label={t('workspace.newDraft')}
                onClick={() => {
                  setCreateMenu(null)
                  onCreateDraft()
                }}
              />
              <WorkspaceContextMenuButton
                icon={<IconTemplate size={15} stroke={1.8} />}
                label={t('workspace.chooseTemplate')}
                onClick={() => {
                  setCreateMenu(null)
                  onOpenTemplateGallery()
                }}
              />
            </div>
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
                  submitLabel: t('workspace.rename')
                })
                setRecentContextMenu(null)
              }}
              onRequestDelete={(entry) => setPendingDeleteRecentEntryId(entry.id)}
              onShowInfo={onShowWorkspacePathInfo}
              onOpenPath={onOpenWorkspacePath}
              onCopyPath={onCopyWorkspacePath}
              onReveal={onRevealWorkspacePath}
            />
          ) : null}
          {workspaceNameDialogRequest ? (
            <WorkspaceNameDialog
              request={workspaceNameDialogRequest}
              onCancel={() => setWorkspaceNameDialogRequest(null)}
              onSubmit={(name) => {
                onRenameRecentEntry(workspaceNameDialogRequest.entry, name)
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
          {tooling ? (
            <WorkspaceSidebarTools
              tooling={tooling}
              workspaceRootPath={activeWorkspaces[0]?.rootPath}
              nodesOpenRequestId={forwardedNodesOpenRequestId}
              gitOpenRequestId={model.isCollapsed ? 0 : gitOpenRequestId}
              slides={slides}
              outlineView={outlineView}
              onOutlineViewChange={onOutlineViewChange}
            />
          ) : null}
          <WorkspaceSidebarResizeHandle />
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
  rect: DOMRect,
  clientX: number,
  clientY: number
): boolean {
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
    return false
  }

  return clientY - rect.top <= 84 || rect.bottom - clientY <= 84
}

function isPointerNearWorkspaceSidebarToolDock(
  rect: DOMRect,
  clientX: number,
  clientY: number
): boolean {
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
    return false
  }

  return rect.bottom - clientY <= 84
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
