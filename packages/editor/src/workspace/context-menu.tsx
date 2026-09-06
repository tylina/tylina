import { useState } from 'react'
import type { JSX, RefObject } from 'react'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconExternalLink from '@tabler/icons-react/dist/esm/icons/IconExternalLink.mjs'
import IconFilePlus from '@tabler/icons-react/dist/esm/icons/IconFilePlus.mjs'
import IconFolderPlus from '@tabler/icons-react/dist/esm/icons/IconFolderPlus.mjs'
import IconInfoCircle from '@tabler/icons-react/dist/esm/icons/IconInfoCircle.mjs'
import IconPencil from '@tabler/icons-react/dist/esm/icons/IconPencil.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'

import type {
  WorkspaceDeleteEntryRequest,
  WorkspacePathActionRequest
} from '@tylina/editor-host/workspace-persistence'
import type {
  WorkspaceSidebarRecentEntry,
  WorkspaceSidebarTreeItem,
  WorkspaceSidebarWorkspace
} from './ui-model'
import {
  createWorkspacePathParent,
  type WorkspaceTreeEditRequest
} from './file-tree-model'
import { useI18n } from '../app/locale'
import { useDialogFocus } from '../app/use-dialog-focus'

export interface WorkspaceTreeContextItem {
  workspace: WorkspaceSidebarWorkspace
  item: WorkspaceSidebarTreeItem | null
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

export interface WorkspaceNameDialogRequest {
  kind: 'rename-recent'
  entry: WorkspaceSidebarRecentEntry
  initialName: string
  submitLabel: string
}

export interface WorkspaceDeleteDialogRequest {
  request: WorkspaceDeleteEntryRequest
  name: string
}

export function WorkspaceTreeContextMenu({
  menuRef,
  state,
  onClose,
  onRequestTreeEdit,
  onRequestDelete,
  onRevealWorkspacePath,
  onShowInfo,
  onOpenPath,
  onCopyPath,
  onCopyText,
  onSearch,
  canMutateEntries = true,
  onToggleMainFile,
  onToggleDocumentFileInvisible,
  onToggleDocumentFileFocus
}: {
  menuRef: RefObject<HTMLDivElement | null>
  state: WorkspaceContextMenuState
  onClose: () => void
  onRequestTreeEdit: (request: WorkspaceTreeEditRequest) => void
  onRequestDelete: (request: WorkspaceDeleteEntryRequest, name: string) => void
  onRevealWorkspacePath?: (request: WorkspacePathActionRequest) => void
  onShowInfo: (request: WorkspacePathActionRequest) => void
  onOpenPath: (request: WorkspacePathActionRequest) => void
  onCopyPath: (request: WorkspacePathActionRequest) => void
  onCopyText: (text: string) => void
  onSearch: (query: string) => void
  canMutateEntries?: boolean
  onToggleMainFile: (filePath: string) => void
  onToggleDocumentFileInvisible: (filePath: string) => void
  onToggleDocumentFileFocus: (filePath: string) => void
}): JSX.Element {
  const { t } = useI18n()
  const { workspace, item } = state.item
  const path = item?.path ?? workspace.rootPath
  const pathRequest = { rootPath: workspace.rootPath, path }
  const createRequestBase = {
    rootPath: workspace.rootPath,
    currentMainFilePath: workspace.mainFilePath
  }
  const createParentPath = item?.kind === 'folder'
    ? item.path
    : item
      ? createWorkspacePathParent(item.path)
      : workspace.rootPath
  const createDepth = item?.kind === 'folder' ? item.depth + 1 : item?.depth ?? 0
  const typstItem = item?.kind === 'file' && item.fileKind === 'typst' ? item : null

  return (
    <div
      ref={menuRef}
      className="workspaceContextMenu"
      role="menu"
      style={{ left: state.x, top: state.y }}
      onClick={(event) => event.stopPropagation()}
    >
      {canMutateEntries ? (
        <>
          <WorkspaceContextMenuButton
            icon={<IconFilePlus size={15} stroke={1.8} />}
            label={t('workspace.newFile')}
            onClick={() => {
              onRequestTreeEdit({
                kind: 'create-file',
                parentPath: createParentPath,
                depth: createDepth
              })
              onClose()
            }}
          />
          <WorkspaceContextMenuButton
            icon={<IconFolderPlus size={15} stroke={1.8} />}
            label={t('workspace.newFolder')}
            onClick={() => {
              onRequestTreeEdit({
                kind: 'create-folder',
                parentPath: createParentPath,
                depth: createDepth
              })
              onClose()
            }}
          />
        </>
      ) : null}
      <WorkspaceContextMenuButton
        icon={<IconSearch size={15} stroke={1.8} />}
        label={t('workspace.contextSearch')}
        onClick={() => {
          onSearch(item?.kind === 'folder' ? item.relativePath : item?.name ?? '')
          onClose()
        }}
      />
      {typstItem ? (
        <>
          <WorkspaceContextMenuSeparator />
          <WorkspaceContextMenuButton
            checked={Boolean(typstItem.isMain)}
            label={t('workspace.mainFile')}
            onClick={() => {
              onToggleMainFile(typstItem.path)
              onClose()
            }}
          />
          <WorkspaceContextMenuButton
            checked={Boolean(typstItem.isDocumentInvisible)}
            label={t('workspace.ignoreInDocument')}
            onClick={() => {
              onToggleDocumentFileInvisible(typstItem.path)
              onClose()
            }}
          />
          <WorkspaceContextMenuButton
            checked={Boolean(typstItem.isDocumentFocus)}
            label={t('workspace.focusInDocument')}
            onClick={() => {
              onToggleDocumentFileFocus(typstItem.path)
              onClose()
            }}
          />
        </>
      ) : null}
      {item && canMutateEntries ? (
        <>
          <WorkspaceContextMenuSeparator />
          <WorkspaceContextMenuButton
            action="rename"
            icon={<IconPencil size={15} stroke={1.8} />}
            label={t('workspace.rename')}
            onClick={() => {
              onRequestTreeEdit({
                kind: 'rename',
                path: item.path,
                parentPath: createWorkspacePathParent(item.path),
                depth: item.depth,
                initialName: item.name
              })
              onClose()
            }}
          />
        </>
      ) : <WorkspaceContextMenuSeparator />}
      <WorkspaceContextMenuButton
        action="show-info"
        icon={<IconInfoCircle size={15} stroke={1.8} />}
        label={t('workspace.showInfo')}
        onClick={() => {
          onShowInfo(pathRequest)
          onClose()
        }}
      />
      <WorkspaceContextMenuButton
        action="open-default"
        icon={<IconExternalLink size={15} stroke={1.8} />}
        label={t('workspace.openDefault')}
        onClick={() => {
          onOpenPath(pathRequest)
          onClose()
        }}
      />
      {item && canMutateEntries ? (
        <WorkspaceContextMenuButton
          icon={<IconTrash size={15} stroke={1.8} />}
          label={t('workspace.delete')}
          destructive
          onClick={() => {
            onRequestDelete({ ...createRequestBase, path: item.path }, item.name)
            onClose()
          }}
        />
      ) : null}
      <WorkspaceContextMenuSeparator />
      <WorkspaceContextMenuButton
        action="copy-full-path"
        icon={<IconCopy size={15} stroke={1.8} />}
        label={t('workspace.copyFullPath')}
        onClick={() => {
          onCopyPath(pathRequest)
          onClose()
        }}
      />
      {item ? (
        <WorkspaceContextMenuButton
          icon={<IconCopy size={15} stroke={1.8} />}
          label={t('workspace.copyRelativePath')}
          onClick={() => {
            onCopyText(item.relativePath)
            onClose()
          }}
        />
      ) : null}
      {onRevealWorkspacePath ? (
      <WorkspaceContextMenuButton
        action="reveal"
        icon={<IconExternalLink size={15} stroke={1.8} />}
        label={t('workspace.reveal')}
        onClick={() => {
          onRevealWorkspacePath(pathRequest)
          onClose()
        }}
      />
      ) : null}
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
  onCopyPath,
  onReveal,
  onMoveToGroup
}: {
  menuRef: RefObject<HTMLDivElement | null>
  state: WorkspaceRecentContextMenuState
  onClose: () => void
  onOpen: (entry: WorkspaceSidebarRecentEntry) => void
  onRequestRename: (entry: WorkspaceSidebarRecentEntry) => void
  onRequestDelete: (entry: WorkspaceSidebarRecentEntry) => void
  onMoveToGroup?: (entry: WorkspaceSidebarRecentEntry) => void
  onShowInfo: (request: WorkspacePathActionRequest) => void
  onOpenPath: (request: WorkspacePathActionRequest) => void
  onCopyPath: (request: WorkspacePathActionRequest) => void
  onReveal?: (request: WorkspacePathActionRequest) => void
}): JSX.Element {
  const { t } = useI18n()
  useDialogFocus(true, menuRef, onClose)
  const { entry } = state
  const path = entry.kind === 'workspace'
    ? entry.rootPath
    : entry.mainFilePath ?? entry.rootPath
  const pathRequest = { rootPath: entry.rootPath, path }

  return (
    <div
      ref={menuRef}
      className="workspaceContextMenu"
      role="menu"
      style={{ left: state.x, top: state.y }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const buttons = [...event.currentTarget.querySelectorAll('button')]
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
          (index + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length
        buttons[next]?.focus()
      }}
    >
      {!entry.isActive ? (
        <WorkspaceContextMenuButton
          icon={<IconExternalLink size={15} stroke={1.8} />}
          label={t('menu.open')}
          onClick={() => {
            onOpen(entry)
            onClose()
          }}
        />
      ) : null}
      <WorkspaceContextMenuButton
        action="rename"
        icon={<IconPencil size={15} stroke={1.8} />}
        label={t('workspace.rename')}
        onClick={() => {
          onRequestRename(entry)
          onClose()
        }}
      />
      <WorkspaceContextMenuSeparator />
      {onMoveToGroup ? <WorkspaceContextMenuButton
        icon={<IconFolderPlus size={15} stroke={1.8} />}
        label={t('workspace.moveToGroup')}
        onClick={() => { onMoveToGroup(entry); onClose() }}
      /> : null}
      <WorkspaceContextMenuButton
        action="show-info"
        icon={<IconInfoCircle size={15} stroke={1.8} />}
        label={t('workspace.showInfo')}
        onClick={() => {
          onShowInfo(pathRequest)
          onClose()
        }}
      />
      <WorkspaceContextMenuButton
        action="open-default"
        icon={<IconExternalLink size={15} stroke={1.8} />}
        label={t('workspace.openDefault')}
        onClick={() => {
          onOpenPath(pathRequest)
          onClose()
        }}
      />
      <WorkspaceContextMenuButton
        action="copy-full-path"
        icon={<IconCopy size={15} stroke={1.8} />}
        label={t('workspace.copyFullPath')}
        onClick={() => {
          onCopyPath(pathRequest)
          onClose()
        }}
      />
      {onReveal ? (
      <WorkspaceContextMenuButton
        action="reveal"
        icon={<IconExternalLink size={15} stroke={1.8} />}
        label={t('workspace.reveal')}
        onClick={() => {
          onReveal(pathRequest)
          onClose()
        }}
      />
      ) : null}
      <WorkspaceContextMenuSeparator />
      <WorkspaceContextMenuButton
        icon={<IconTrash size={15} stroke={1.8} />}
        action="delete-recent"
        label={entry.kind === 'untitled'
          ? t('workspace.deleteDraft')
          : t('workspace.removeRecents')}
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
  const { t } = useI18n()
  const [name, setName] = useState(request.initialName)
  const normalizedName = name.trim()
  const title = request.entry.kind === 'untitled'
    ? t('workspace.renameDraft')
    : request.entry.kind === 'file'
      ? t('workspace.renameFile')
      : t('workspace.renameWorkspace')
  const canSubmit =
    normalizedName.length > 0 &&
    normalizedName !== request.initialName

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
            {t('workspace.cancel')}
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
  const { t } = useI18n()
  const title = t('workspace.deleteNamed', { name: request.name })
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
        aria-label={title}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
          }
        }}
      >
        <span className="workspaceNameDialogLabel">{title}</span>
        <div className="workspaceNameDialogActions">
          <button className="workspaceNameDialogButton" type="button" onClick={onCancel}>
            {t('workspace.cancel')}
          </button>
          <button
            autoFocus
            className="workspaceNameDialogButton"
            data-destructive="true"
            data-workspace-delete-confirm
            type="button"
            onClick={onConfirm}
          >
            {t('workspace.delete')}
          </button>
        </div>
      </div>
    </div>
  )
}

export function WorkspaceContextMenuButton({
  action,
  icon,
  label,
  checked,
  destructive = false,
  onClick
}: {
  action?: string
  icon?: JSX.Element
  label: string
  checked?: boolean
  destructive?: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      className="workspaceContextMenuButton"
      aria-checked={checked === undefined ? undefined : checked}
      data-workspace-action={action}
      data-checked={checked === undefined ? undefined : checked ? 'true' : 'false'}
      data-destructive={destructive ? 'true' : 'false'}
      role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      type="button"
      onClick={onClick}
    >
      <span className="workspaceContextMenuIcon" aria-hidden="true">
        {checked === undefined
          ? icon
          : <IconCheck size={15} stroke={2} style={{ opacity: checked ? 1 : 0 }} />}
      </span>
      <span>{label}</span>
    </button>
  )
}

function WorkspaceContextMenuSeparator(): JSX.Element {
  return <div className="workspaceContextMenuSeparator" role="separator" />
}
