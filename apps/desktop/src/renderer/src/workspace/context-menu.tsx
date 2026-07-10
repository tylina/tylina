import { useState } from 'react'
import type { JSX, RefObject } from 'react'
import {
  IconCopy,
  IconExternalLink,
  IconFilePlus,
  IconFolderPlus,
  IconInfoCircle,
  IconPencil,
  IconSearch,
  IconTrash
} from '@tabler/icons-react'

import type {
  WorkspaceCreateEntryRequest,
  WorkspaceDeleteEntryRequest,
  WorkspaceRenameEntryRequest
} from '../../../shared/workspace-persistence'
import type {
  WorkspaceSidebarRecentEntry,
  WorkspaceSidebarTreeItem,
  WorkspaceSidebarWorkspace
} from './ui-model'

export interface WorkspaceTreeContextItem {
  workspace: WorkspaceSidebarWorkspace
  item: WorkspaceSidebarTreeItem
}

export interface WorkspaceContextMenuState {
  x: number
  y: number
  item: WorkspaceTreeContextItem
}

export interface WorkspaceRecentContextMenuState {
  x: number
  y: number
  entry: WorkspaceSidebarRecentEntry
}

export type WorkspaceNameDialogRequest =
  | {
      kind: 'create-entry'
      request: Omit<WorkspaceCreateEntryRequest, 'name'>
      initialName: string
      title: string
      submitLabel: 'Create'
    }
  | {
      kind: 'rename-tree-entry'
      request: Omit<WorkspaceRenameEntryRequest, 'name'>
      initialName: string
      title: string
      submitLabel: 'Rename'
    }
  | {
      kind: 'rename-recent'
      entry: WorkspaceSidebarRecentEntry
      initialName: string
      submitLabel: 'Rename'
    }

export interface WorkspaceDeleteDialogRequest {
  request: WorkspaceDeleteEntryRequest
  name: string
}

export function WorkspaceTreeContextMenu({
  menuRef,
  state,
  onClose,
  onRequestNameDialog,
  onRequestDelete,
  onRevealWorkspacePath,
  onShowInfo,
  onOpenPath,
  onCopyText,
  onSearch
}: {
  menuRef: RefObject<HTMLDivElement | null>
  state: WorkspaceContextMenuState
  onClose: () => void
  onRequestNameDialog: (request: WorkspaceNameDialogRequest) => void
  onRequestDelete: (request: WorkspaceDeleteEntryRequest, name: string) => void
  onRevealWorkspacePath: (path: string) => void
  onShowInfo: (item: WorkspaceTreeContextItem) => void
  onOpenPath: (path: string) => void
  onCopyText: (text: string) => void
  onSearch: (query: string) => void
}): JSX.Element {
  const { workspace, item } = state.item
  const createRequestBase = {
    rootPath: workspace.rootPath,
    currentMainFilePath: workspace.mainFilePath
  }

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
          onRequestNameDialog({
            kind: 'create-entry',
            request: {
              ...createRequestBase,
              parentPath: createWorkspaceContextParentPath(item),
              kind: 'file'
            },
            initialName: '',
            title: 'New file',
            submitLabel: 'Create'
          })
          onClose()
        }}
      />
      <WorkspaceContextMenuButton
        icon={<IconFolderPlus size={15} stroke={1.8} />}
        label="New folder"
        onClick={() => {
          onRequestNameDialog({
            kind: 'create-entry',
            request: {
              ...createRequestBase,
              parentPath: createWorkspaceContextParentPath(item),
              kind: 'folder'
            },
            initialName: '',
            title: 'New folder',
            submitLabel: 'Create'
          })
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
          onRequestNameDialog({
            kind: 'rename-tree-entry',
            request: { ...createRequestBase, path: item.path },
            initialName: item.name,
            title: item.kind === 'folder' ? 'Rename folder' : 'Rename file',
            submitLabel: 'Rename'
          })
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
          onRequestDelete({ ...createRequestBase, path: item.path }, item.name)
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

export function WorkspaceRecentContextMenu({
  menuRef,
  state,
  onClose,
  onOpen,
  onRequestRename,
  onRequestDelete,
  onShowInfo,
  onOpenPath,
  onCopyText,
  onReveal
}: {
  menuRef: RefObject<HTMLDivElement | null>
  state: WorkspaceRecentContextMenuState
  onClose: () => void
  onOpen: (entry: WorkspaceSidebarRecentEntry) => void
  onRequestRename: (entry: WorkspaceSidebarRecentEntry) => void
  onRequestDelete: (entry: WorkspaceSidebarRecentEntry) => void
  onShowInfo: (path: string) => void
  onOpenPath: (path: string) => void
  onCopyText: (text: string) => void
  onReveal: (path: string) => void
}): JSX.Element {
  const { entry } = state
  const path = entry.kind === 'file' ? entry.mainFilePath ?? entry.rootPath : entry.rootPath
  const hasExternalPath = entry.kind !== 'untitled'

  return (
    <div
      ref={menuRef}
      className="workspaceContextMenu"
      role="menu"
      style={{ left: state.x, top: state.y }}
      onClick={(event) => event.stopPropagation()}
    >
      {!entry.isActive ? (
        <WorkspaceContextMenuButton
          icon={<IconExternalLink size={15} stroke={1.8} />}
          label="Open"
          onClick={() => {
            onOpen(entry)
            onClose()
          }}
        />
      ) : null}
      <WorkspaceContextMenuButton
        icon={<IconPencil size={15} stroke={1.8} />}
        label="Rename"
        onClick={() => {
          onRequestRename(entry)
          onClose()
        }}
      />
      {hasExternalPath ? (
        <>
          <WorkspaceContextMenuSeparator />
          <WorkspaceContextMenuButton
            icon={<IconInfoCircle size={15} stroke={1.8} />}
            label="Show info"
            onClick={() => {
              onShowInfo(path)
              onClose()
            }}
          />
          <WorkspaceContextMenuButton
            icon={<IconExternalLink size={15} stroke={1.8} />}
            label="Open with default application"
            onClick={() => {
              onOpenPath(path)
              onClose()
            }}
          />
          <WorkspaceContextMenuButton
            icon={<IconCopy size={15} stroke={1.8} />}
            label="Copy full path"
            onClick={() => {
              onCopyText(path)
              onClose()
            }}
          />
          <WorkspaceContextMenuButton
            icon={<IconExternalLink size={15} stroke={1.8} />}
            label="Reveal in File Manager"
            onClick={() => {
              onReveal(path)
              onClose()
            }}
          />
        </>
      ) : null}
      <WorkspaceContextMenuSeparator />
      <WorkspaceContextMenuButton
        icon={<IconTrash size={15} stroke={1.8} />}
        label={entry.kind === 'untitled' ? 'Delete Draft' : 'Remove from Recents'}
        destructive={entry.kind === 'untitled'}
        onClick={() => {
          onRequestDelete(entry)
          onClose()
        }}
      />
    </div>
  )
}

export function WorkspaceNameDialog({
  request,
  onCancel,
  onSubmit
}: {
  request: WorkspaceNameDialogRequest
  onCancel: () => void
  onSubmit: (name: string) => void
}): JSX.Element {
  const [name, setName] = useState(request.initialName)
  const normalizedName = name.trim()
  const title =
    request.kind === 'rename-recent'
      ? request.entry.kind === 'untitled'
        ? 'Rename Draft'
        : request.entry.kind === 'file'
          ? 'Rename file'
          : 'Rename workspace'
      : request.title
  const canSubmit =
    normalizedName.length > 0 &&
    (request.kind === 'create-entry' || normalizedName !== request.initialName)

  return (
    <div
      className="workspaceNameDialogBackdrop"
      data-workspace-name-dialog
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel()
        }
      }}
    >
      <form
        className="workspaceNameDialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(event) => {
          event.preventDefault()
          if (canSubmit) {
            onSubmit(normalizedName)
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
      >
        <label className="workspaceNameDialogLabel">
          <span>{title}</span>
          <input
            autoFocus
            className="workspaceNameDialogInput"
            data-workspace-name-input
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <div className="workspaceNameDialogActions">
          <button className="workspaceNameDialogButton" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button
            className="workspaceNameDialogButton"
            data-primary="true"
            data-workspace-name-confirm
            disabled={!canSubmit}
            type="submit"
          >
            {request.submitLabel}
          </button>
        </div>
      </form>
    </div>
  )
}

export function WorkspaceDeleteDialog({
  request,
  onCancel,
  onConfirm
}: {
  request: WorkspaceDeleteDialogRequest
  onCancel: () => void
  onConfirm: () => void
}): JSX.Element {
  return (
    <div
      className="workspaceNameDialogBackdrop"
      data-workspace-delete-dialog
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel()
        }
      }}
    >
      <div
        className="workspaceNameDialog"
        role="alertdialog"
        aria-modal="true"
        aria-label={`Delete ${request.name}`}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
      >
        <span className="workspaceNameDialogLabel">Delete {request.name}?</span>
        <div className="workspaceNameDialogActions">
          <button className="workspaceNameDialogButton" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button
            autoFocus
            className="workspaceNameDialogButton"
            data-destructive="true"
            data-workspace-delete-confirm
            type="button"
            onClick={onConfirm}
          >
            Delete
          </button>
        </div>
      </div>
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

function createWorkspaceContextParentPath(item: WorkspaceSidebarTreeItem): string {
  return item.kind === 'folder' ? item.path : dirname(item.path)
}

function dirname(path: string): string {
  const normalizedPath = path.replace(/\\/gu, '/')
  const separator = normalizedPath.lastIndexOf('/')
  return separator > 0 ? normalizedPath.slice(0, separator) : normalizedPath
}
