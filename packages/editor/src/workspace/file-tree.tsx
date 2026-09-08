import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, DragEvent, JSX, MouseEvent } from 'react'
import IconBook from '@tabler/icons-react/dist/esm/icons/IconBook.mjs'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconDatabase from '@tabler/icons-react/dist/esm/icons/IconDatabase.mjs'
import IconFileDescription from '@tabler/icons-react/dist/esm/icons/IconFileDescription.mjs'
import IconFilePlus from '@tabler/icons-react/dist/esm/icons/IconFilePlus.mjs'
import IconFileTypography from '@tabler/icons-react/dist/esm/icons/IconFileTypography.mjs'
import IconFolder from '@tabler/icons-react/dist/esm/icons/IconFolder.mjs'
import IconFolderPlus from '@tabler/icons-react/dist/esm/icons/IconFolderPlus.mjs'
import IconInfoCircle from '@tabler/icons-react/dist/esm/icons/IconInfoCircle.mjs'
import IconPhoto from '@tabler/icons-react/dist/esm/icons/IconPhoto.mjs'
import type { Icon } from '@tabler/icons-react'

import type {
  WorkspaceCreateEntryRequest,
  WorkspaceImportEntriesRequest,
  WorkspaceImportFilesRequest,
  WorkspaceMoveEntryRequest,
  WorkspaceRenameEntryRequest
} from '@tylina/editor-host/workspace-persistence'
import { useI18n } from '../app/locale'
import type {
  WorkspaceSidebarTreeFile,
  WorkspaceSidebarTreeItem,
  WorkspaceSidebarWorkspace
} from './ui-model'
import {
  createVisibleWorkspaceTreeItems,
  createWorkspaceGroupMetaLabel
} from './sidebar-ui-model'
import {
  createWorkspaceTreeActiveRepresentativePath
} from './tree-expansion'
import {
  canMoveWorkspaceEntryToParent,
  createWorkspaceInternalDragData,
  createWorkspacePathBasename,
  createWorkspacePathParent,
  parseWorkspaceInternalDragData,
  resolveWorkspaceTreeCommitName,
  resolveWorkspaceTreeCreateEditorIndex,
  TYLINA_WORKSPACE_ENTRY_DRAG_TYPE,
  type WorkspaceTreeEditRequest
} from './file-tree-model'

interface PendingWorkspaceTransfer {
  kind: 'move' | 'import'
  title: string
  description: string
  moveRequest?: WorkspaceMoveEntryRequest
  importRequest?: WorkspaceImportEntriesRequest
  importFilesRequest?: WorkspaceImportFilesRequest
}

const WORKSPACE_SOURCE_OPEN_HINT_DELAY_MS = 500
const WORKSPACE_SOURCE_OPEN_HINT_DURATION_MS = 3200

export function WorkspaceFileTree({
  workspace,
  expandedFolderPaths,
  fileNameSearchQuery,
  fileContentSearchQuery,
  editRequest,
  onToggleFolder,
  onRequestEdit,
  onCancelEdit,
  onCreateWorkspaceEntry,
  onRenameWorkspaceEntry,
  onMoveWorkspaceEntry,
  onImportWorkspaceEntries,
  onImportWorkspaceFiles,
  resolveDroppedFilePath,
  resolveFileSearchContent,
  revealedFilePath,
  revealRequestId,
  canMutateEntries = true,
  isSourceVisible,
  onOpenSourceFile,
  onSwitchMainFile,
  onContextMenu
}: {
  workspace: WorkspaceSidebarWorkspace
  expandedFolderPaths: ReadonlySet<string>
  fileNameSearchQuery: string
  fileContentSearchQuery: string
  editRequest: WorkspaceTreeEditRequest | null
  onToggleFolder: (folderPath: string) => void
  onRequestEdit: (request: WorkspaceTreeEditRequest) => void
  onCancelEdit: () => void
  onCreateWorkspaceEntry: (request: WorkspaceCreateEntryRequest) => void
  onRenameWorkspaceEntry: (request: WorkspaceRenameEntryRequest) => void
  onMoveWorkspaceEntry: (request: WorkspaceMoveEntryRequest) => void
  onImportWorkspaceEntries: (request: WorkspaceImportEntriesRequest) => void
  onImportWorkspaceFiles?: (request: WorkspaceImportFilesRequest) => void
  resolveDroppedFilePath?: (file: File) => string
  resolveFileSearchContent?: (
    workspaceRootPath: string,
    filePath: string
  ) => string | undefined
  revealedFilePath?: string | null
  revealRequestId?: number
  canMutateEntries?: boolean
  isSourceVisible: boolean
  onOpenSourceFile: (filePath: string) => void
  onSwitchMainFile: (filePath: string) => void
  onContextMenu: (
    event: MouseEvent<HTMLElement>,
    item: WorkspaceSidebarTreeItem | null
  ) => void
}): JSX.Element {
  const { t } = useI18n()
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null)
  const [pendingTransfer, setPendingTransfer] =
    useState<PendingWorkspaceTransfer | null>(null)
  const [isSourceOpenHintVisible, setIsSourceOpenHintVisible] = useState(false)
  const [locatedFilePath, setLocatedFilePath] = useState<string | null>(null)
  const sourceOpenHintDelayTimerRef = useRef<number | null>(null)
  const sourceOpenHintDismissTimerRef = useRef<number | null>(null)
  const appliedRevealRequestIdRef = useRef(0)
  const treeRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => () => {
    if (sourceOpenHintDelayTimerRef.current !== null) {
      window.clearTimeout(sourceOpenHintDelayTimerRef.current)
    }
    if (sourceOpenHintDismissTimerRef.current !== null) {
      window.clearTimeout(sourceOpenHintDismissTimerRef.current)
    }
  }, [])
  const visibleTreeItems = useMemo(
    () =>
      createVisibleWorkspaceTreeItems({
        treeItems: workspace.treeItems,
        expandedFolderPaths,
        fileNameSearchQuery,
        fileContentSearchQuery,
        workspaceRootPath: workspace.rootPath,
        resolveFileSearchContent
      }),
    [
      expandedFolderPaths,
      fileContentSearchQuery,
      fileNameSearchQuery,
      resolveFileSearchContent,
      workspace.rootPath,
      workspace.treeItems
    ]
  )
  const activeTreeItemPath = useMemo(
    () =>
      createWorkspaceTreeActiveRepresentativePath(
        workspace,
        new Set(visibleTreeItems.map((item) => item.path))
      ),
    [visibleTreeItems, workspace]
  )
  useEffect(() => {
    if (
      !revealedFilePath ||
      !revealRequestId ||
      appliedRevealRequestIdRef.current === revealRequestId
    ) return
    const row = Array.from(
      treeRef.current?.querySelectorAll<HTMLElement>(
        '[data-workspace-file-path]'
      ) ?? []
    ).find((candidate) =>
      candidate.dataset.workspaceFilePath === revealedFilePath
    )
    if (!row) return
    appliedRevealRequestIdRef.current = revealRequestId
    setLocatedFilePath(revealedFilePath)
    row?.scrollIntoView?.({ block: 'nearest' })
  }, [revealRequestId, revealedFilePath, visibleTreeItems])
  const createEditorIndex = useMemo(
    () =>
      resolveWorkspaceTreeCreateEditorIndex({
        request: editRequest,
        entries: visibleTreeItems
      }),
    [editRequest, visibleTreeItems]
  )
  const mutationBase = {
    rootPath: workspace.rootPath,
    currentMainFilePath: workspace.mainFilePath
  }

  const dismissSourceOpenHint = (): void => {
    if (sourceOpenHintDelayTimerRef.current !== null) {
      window.clearTimeout(sourceOpenHintDelayTimerRef.current)
      sourceOpenHintDelayTimerRef.current = null
    }
    if (sourceOpenHintDismissTimerRef.current !== null) {
      window.clearTimeout(sourceOpenHintDismissTimerRef.current)
      sourceOpenHintDismissTimerRef.current = null
    }
    setIsSourceOpenHintVisible(false)
  }

  const showSourceOpenHint = (): void => {
    dismissSourceOpenHint()
    sourceOpenHintDelayTimerRef.current = window.setTimeout(() => {
      sourceOpenHintDelayTimerRef.current = null
      setIsSourceOpenHintVisible(true)
      sourceOpenHintDismissTimerRef.current = window.setTimeout(() => {
        sourceOpenHintDismissTimerRef.current = null
        setIsSourceOpenHintVisible(false)
      }, WORKSPACE_SOURCE_OPEN_HINT_DURATION_MS)
    }, WORKSPACE_SOURCE_OPEN_HINT_DELAY_MS)
  }

  const handleFileClick = (
    event: MouseEvent<HTMLButtonElement>,
    item: WorkspaceSidebarTreeFile
  ): void => {
    if (!item.canOpenAsSource || event.detail > 1) return
    setLocatedFilePath(null)

    if (workspace.mainFilePath !== null && item.canOpenAsMain && !isSourceVisible) {
      showSourceOpenHint()
      return
    }

    dismissSourceOpenHint()
    onOpenSourceFile(item.path)
  }

  const handleFileDoubleClick = (item: WorkspaceSidebarTreeFile): void => {
    setLocatedFilePath(null)
    dismissSourceOpenHint()
    if (item.canOpenAsMain) onSwitchMainFile(item.path)
  }

  const requestCreate = (kind: 'file' | 'folder', parentPath: string, depth: number): void => {
    if (!canMutateEntries) return
    onRequestEdit({
      kind: kind === 'file' ? 'create-file' : 'create-folder',
      parentPath,
      depth
    })
  }

  const submitEdit = (request: WorkspaceTreeEditRequest, name: string): void => {
    if (!canMutateEntries) {
      onCancelEdit()
      return
    }
    if (request.kind === 'rename') {
      onRenameWorkspaceEntry({
        ...mutationBase,
        path: request.path,
        name
      })
    } else {
      onCreateWorkspaceEntry({
        ...mutationBase,
        parentPath: request.parentPath,
        name,
        kind: request.kind === 'create-file' ? 'file' : 'folder'
      })
    }
    onCancelEdit()
  }

  const handleDrop = (
    event: DragEvent<HTMLElement>,
    targetParentPath: string,
    targetLabel: string
  ): void => {
    event.preventDefault()
    event.stopPropagation()
    setDropTargetPath(null)
    if (!canMutateEntries) return

    const internalPayload = parseWorkspaceInternalDragData(
      event.dataTransfer.getData(TYLINA_WORKSPACE_ENTRY_DRAG_TYPE)
    )
    if (internalPayload?.rootPath === workspace.rootPath) {
      if (!canMoveWorkspaceEntryToParent({
        sourcePath: internalPayload.path,
        targetParentPath
      })) {
        return
      }
      setPendingTransfer({
        kind: 'move',
        title: t('workspace.moveConfirmTitle'),
        description: t('workspace.moveConfirmDescription', {
          name: internalPayload.name,
          target: targetLabel
        }),
        moveRequest: {
          ...mutationBase,
          path: internalPayload.path,
          targetParentPath
        }
      })
      return
    }

    if (onImportWorkspaceFiles && event.dataTransfer.files.length > 0) {
      const files = Array.from(event.dataTransfer.files)
      setPendingTransfer({
        kind: 'import', title: t('workspace.importConfirmTitle'),
        description: t('workspace.importConfirmDescription', { count: files.length, target: targetLabel }),
        importFilesRequest: { ...mutationBase, files, targetParentPath }
      })
      return
    }

    if (!resolveDroppedFilePath || event.dataTransfer.files.length === 0) {
      return
    }
    const droppedFiles = Array.from(event.dataTransfer.files)
    const sourcePaths = droppedFiles
      .map((file) => resolveDroppedFilePath(file))
      .filter((path) => path.length > 0)
    if (sourcePaths.length === 0) {
      return
    }
    setPendingTransfer({
      kind: 'import',
      title: t('workspace.importConfirmTitle'),
      description: t('workspace.importConfirmDescription', {
        count: sourcePaths.length,
        target: targetLabel
      }),
      importRequest: {
        ...mutationBase,
        sourcePaths,
        targetParentPath
      }
    })
  }

  const renderCreateEditor = (parentPath: string): JSX.Element | null => {
    if (!editRequest || editRequest.kind === 'rename' || editRequest.parentPath !== parentPath) {
      return null
    }
    return (
      <WorkspaceTreeInlineEditor
        key={`create:${editRequest.kind}:${parentPath}`}
        request={editRequest}
        onCancel={onCancelEdit}
        resolveCommitName={(value) => resolveWorkspaceTreeCommitName({
          request: editRequest,
          value,
          entries: workspace.treeItems
        })}
        onSubmit={(name) => submitEdit(editRequest, name)}
      />
    )
  }

  const renderTreeRow = (item: WorkspaceSidebarTreeItem): JSX.Element => {
    if (editRequest?.kind === 'rename' && editRequest.path === item.path) {
      return (
        <WorkspaceTreeInlineEditor
          key={`rename:${item.path}`}
          request={editRequest}
          onCancel={onCancelEdit}
          resolveCommitName={(value) => resolveWorkspaceTreeCommitName({
            request: editRequest,
            value,
            entries: workspace.treeItems
          })}
          onSubmit={(name) => submitEdit(editRequest, name)}
        />
      )
    }

    if (item.kind === 'folder') {
      return (
        <div key={item.path}>
          <button
            className="workspaceFolderItem"
            data-workspace-tree-row
            data-active={activeTreeItemPath === item.path ? 'true' : 'false'}
            data-expanded={expandedFolderPaths.has(item.path) ? 'true' : 'false'}
            data-drop-target={dropTargetPath === item.path ? 'true' : 'false'}
            draggable={canMutateEntries}
            style={createWorkspaceTreeIndentStyle(item.depth)}
            type="button"
            title={item.relativePath}
            onClick={() => {
              dismissSourceOpenHint()
              onToggleFolder(item.path)
            }}
            onContextMenu={(event) => onContextMenu(event, item)}
            onDragStart={(event) => startWorkspaceEntryDrag(event, workspace, item)}
            onDragEnd={() => setDropTargetPath(null)}
            onDragOver={(event) => {
              if (canMutateEntries && canAcceptWorkspaceDrop(event.dataTransfer)) {
                event.preventDefault()
                event.stopPropagation()
                event.dataTransfer.dropEffect = hasInternalWorkspaceDrag(event.dataTransfer)
                  ? 'move'
                  : 'copy'
                setDropTargetPath(item.path)
              }
            }}
            onDrop={(event) => handleDrop(event, item.path, item.name)}
          >
            <span className="workspaceTreeIcon" aria-hidden="true">
              <IconChevronDown size={13} stroke={1.8} />
            </span>
            <span className="workspaceTreeIcon workspaceTreeIconFolder" aria-hidden="true">
              <IconFolder size={15} stroke={1.7} />
            </span>
            <span className="workspaceFileName">{item.name}</span>
          </button>
        </div>
      )
    }

    return (
      <button
        className="workspaceFileButton"
        data-workspace-tree-row
        data-active={activeTreeItemPath === item.path ? 'true' : 'false'}
        data-main={item.isMain ? 'true' : 'false'}
        data-document-invisible={item.isDocumentInvisible ? 'true' : 'false'}
        data-document-focus={item.isDocumentFocus ? 'true' : 'false'}
        data-revealed={locatedFilePath === item.path ? 'true' : 'false'}
        data-workspace-file-path={item.path}
        data-can-open-source={item.canOpenAsSource ? 'true' : 'false'}
        data-can-open-main={item.canOpenAsMain ? 'true' : 'false'}
        data-drop-target={dropTargetPath === item.path ? 'true' : 'false'}
        key={item.path}
        draggable={canMutateEntries}
        style={createWorkspaceTreeIndentStyle(item.depth)}
        type="button"
        title={item.relativePath}
        onClick={(event) => handleFileClick(event, item)}
        onDoubleClick={() => handleFileDoubleClick(item)}
        onContextMenu={(event) => onContextMenu(event, item)}
        onDragStart={(event) => startWorkspaceEntryDrag(event, workspace, item)}
        onDragEnd={() => setDropTargetPath(null)}
        onDragOver={(event) => {
          if (canMutateEntries && canAcceptWorkspaceDrop(event.dataTransfer)) {
            event.preventDefault()
            event.stopPropagation()
            event.dataTransfer.dropEffect = hasInternalWorkspaceDrag(event.dataTransfer)
              ? 'move'
              : 'copy'
            setDropTargetPath(item.path)
          }
        }}
        onDrop={(event) => handleDrop(
          event,
          createWorkspacePathParent(item.path),
          createWorkspacePathBasename(createWorkspacePathParent(item.path)) || workspace.label
        )}
      >
        <span
          className="workspaceTreeIcon workspaceTreeIconFile"
          data-workspace-file-icon={item.fileKind}
          aria-hidden="true"
        >
          {renderWorkspaceFileIcon(item)}
        </span>
        <span className="workspaceFileName">{item.name}</span>
        {item.isMain || item.isDocumentInvisible || item.isDocumentFocus ? (
          <span className="workspaceFileBadges">
            {item.isMain ? <span className="workspaceFileBadge" data-kind="main">{t('workspace.badgeMain')}</span> : null}
            {item.isDocumentInvisible ? (
              <span className="workspaceFileBadge" data-kind="ignore">{t('workspace.badgeIgnore')}</span>
            ) : null}
            {item.isDocumentFocus ? (
              <span className="workspaceFileBadge" data-kind="focus">{t('workspace.badgeFocus')}</span>
            ) : null}
          </span>
        ) : null}
      </button>
    )
  }

  const treeRows = visibleTreeItems.map(renderTreeRow)
  if (createEditorIndex !== null && editRequest && editRequest.kind !== 'rename') {
    const editor = renderCreateEditor(editRequest.parentPath)
    if (editor) treeRows.splice(createEditorIndex, 0, editor)
  }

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
        <span>{t('workspace.itemCount', { count: workspace.entryCount })}</span>
      </div>
      <div
        ref={treeRef}
        className="workspaceFileTree"
        data-workspace-root-drop-zone
        data-drop-target={dropTargetPath === workspace.rootPath ? 'true' : 'false'}
        onContextMenu={(event) => {
          const target = event.target
          if (!(target instanceof Element) || !target.closest('[data-workspace-tree-row]')) {
            onContextMenu(event, null)
          }
        }}
        onDragOver={(event) => {
          if (canMutateEntries && canAcceptWorkspaceDrop(event.dataTransfer)) {
            event.preventDefault()
            event.dataTransfer.dropEffect = hasInternalWorkspaceDrag(event.dataTransfer)
              ? 'move'
              : 'copy'
            setDropTargetPath(workspace.rootPath)
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDropTargetPath(null)
          }
        }}
        onDrop={(event) => handleDrop(event, workspace.rootPath, workspace.label)}
      >
        {treeRows}
        {canMutateEntries ? (
          <div className="workspaceFileTreeCreateSlot" aria-label={t('workspace.createEntry')}>
            <button
              className="workspaceFileTreeCreateButton"
              data-workspace-action="new-file"
              type="button"
              title={t('workspace.newFile')}
              aria-label={t('workspace.newFile')}
              onClick={() => requestCreate('file', workspace.rootPath, 0)}
            >
              <IconFilePlus size={16} stroke={1.8} />
            </button>
            <button
              className="workspaceFileTreeCreateButton"
              data-workspace-action="new-folder"
              type="button"
              title={t('workspace.newFolder')}
              aria-label={t('workspace.newFolder')}
              onClick={() => requestCreate('folder', workspace.rootPath, 0)}
            >
              <IconFolderPlus size={16} stroke={1.8} />
            </button>
          </div>
        ) : null}
      </div>
      {pendingTransfer ? (
        <WorkspaceTransferDialog
          transfer={pendingTransfer}
          onCancel={() => setPendingTransfer(null)}
          onConfirm={() => {
            if (pendingTransfer.kind === 'move' && pendingTransfer.moveRequest) {
              onMoveWorkspaceEntry(pendingTransfer.moveRequest)
            } else if (pendingTransfer.importFilesRequest) {
              onImportWorkspaceFiles?.(pendingTransfer.importFilesRequest)
            } else if (pendingTransfer.importRequest) {
              onImportWorkspaceEntries(pendingTransfer.importRequest)
            }
            setPendingTransfer(null)
          }}
        />
      ) : null}
      {isSourceOpenHintVisible ? (
        <div className="workspaceSourceOpenHint" role="status" aria-live="polite">
          <IconInfoCircle size={16} stroke={1.8} aria-hidden="true" />
          <span>{t('workspace.typstSourceOpenHint')}</span>
        </div>
      ) : null}
    </section>
  )
}

function WorkspaceTreeInlineEditor({
  request,
  onCancel,
  resolveCommitName,
  onSubmit
}: {
  request: WorkspaceTreeEditRequest
  onCancel: () => void
  resolveCommitName: (value: string) => string | null
  onSubmit: (name: string) => void
}): JSX.Element {
  const { t } = useI18n()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const didFinishRef = useRef(false)
  const [value, setValue] = useState(
    request.kind === 'rename'
      ? request.initialName
      : request.kind === 'create-file'
        ? 'untitled.typ'
        : ''
  )
  const commitName = resolveCommitName(value)

  const finish = (action: () => void): void => {
    if (didFinishRef.current) return
    didFinishRef.current = true
    action()
  }

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.focus()
    if (request.kind === 'create-file') {
      input.select()
    } else if (request.kind === 'rename') {
      const initialValue = request.initialName
      const extensionIndex = initialValue.lastIndexOf('.')
      input.setSelectionRange(0, extensionIndex > 0 ? extensionIndex : initialValue.length)
    }
  }, [request])

  return (
    <form
      className="workspaceTreeInlineEditor"
      data-entry-kind={request.kind === 'create-folder' ? 'folder' : 'file'}
      data-workspace-tree-inline-editor={request.kind}
      style={createWorkspaceTreeIndentStyle(request.depth)}
      onSubmit={(event) => {
        event.preventDefault()
        if (commitName) finish(() => onSubmit(commitName))
      }}
    >
      {request.kind === 'create-folder' ? (
        <>
          <span
            className="workspaceTreeIcon workspaceTreeInlineFolderDisclosure"
            data-workspace-folder-disclosure
            aria-hidden="true"
          >
            <IconChevronDown size={13} stroke={1.8} />
          </span>
          <span className="workspaceTreeIcon workspaceTreeIconFolder" aria-hidden="true">
            <IconFolder size={15} stroke={1.7} />
          </span>
        </>
      ) : (
        <span className="workspaceTreeIcon workspaceTreeIconFile" aria-hidden="true">
          <IconFileTypography size={15} stroke={1.7} />
        </span>
      )}
      <input
        ref={inputRef}
        value={value}
        placeholder={request.kind === 'create-file' ? 'untitled.typ' : t('workspace.folderName')}
        aria-label={request.kind === 'rename' ? t('workspace.rename') : t('workspace.createEntry')}
        onChange={(event) => setValue(event.currentTarget.value)}
        onBlur={() => {
          if (commitName) {
            finish(() => onSubmit(commitName))
          } else {
            finish(onCancel)
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            finish(onCancel)
          }
        }}
      />
    </form>
  )
}

function WorkspaceTransferDialog({
  transfer,
  onCancel,
  onConfirm
}: {
  transfer: PendingWorkspaceTransfer
  onCancel: () => void
  onConfirm: () => void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div
      className="workspaceNameDialogBackdrop"
      data-workspace-transfer-dialog
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <div
        className="workspaceTransferDialog"
        role="alertdialog"
        aria-modal="true"
        aria-label={transfer.title}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
      >
        <strong>{transfer.title}</strong>
        <p>{transfer.description}</p>
        <div className="workspaceNameDialogActions">
          <button className="workspaceNameDialogButton" type="button" onClick={onCancel}>
            {t('workspace.cancel')}
          </button>
          <button
            autoFocus
            className="workspaceNameDialogButton"
            data-primary="true"
            data-workspace-transfer-confirm
            type="button"
            onClick={onConfirm}
          >
            {transfer.kind === 'move' ? t('workspace.move') : t('workspace.copy')}
          </button>
        </div>
      </div>
    </div>
  )
}

function startWorkspaceEntryDrag(
  event: DragEvent<HTMLElement>,
  workspace: WorkspaceSidebarWorkspace,
  item: WorkspaceSidebarTreeItem
): void {
  event.dataTransfer.effectAllowed = 'copyMove'
  event.dataTransfer.setData(
    TYLINA_WORKSPACE_ENTRY_DRAG_TYPE,
    createWorkspaceInternalDragData({
      rootPath: workspace.rootPath,
      path: item.path,
      relativePath: item.relativePath,
      name: item.name,
      kind: item.kind
    })
  )
}

function canAcceptWorkspaceDrop(dataTransfer: DataTransfer): boolean {
  return hasInternalWorkspaceDrag(dataTransfer) || Array.from(dataTransfer.types).includes('Files')
}

function hasInternalWorkspaceDrag(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types).includes(TYLINA_WORKSPACE_ENTRY_DRAG_TYPE)
}

function createWorkspaceTreeIndentStyle(depth: number): CSSProperties {
  return { '--workspace-file-indent': `${depth * 14}px` } as CSSProperties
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
  if (kind === 'typst') return IconFileTypography
  if (kind === 'image') return IconPhoto
  if (kind === 'data') return IconDatabase
  if (kind === 'bibliography') return IconBook
  return IconFileDescription
}
