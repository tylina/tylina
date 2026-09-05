import IconAlignBoxBottomCenter from '@tabler/icons-react/dist/esm/icons/IconAlignBoxBottomCenter.mjs'
import IconAlignBoxCenterMiddle from '@tabler/icons-react/dist/esm/icons/IconAlignBoxCenterMiddle.mjs'
import IconAlignBoxLeftMiddle from '@tabler/icons-react/dist/esm/icons/IconAlignBoxLeftMiddle.mjs'
import IconAlignBoxRightMiddle from '@tabler/icons-react/dist/esm/icons/IconAlignBoxRightMiddle.mjs'
import IconAlignBoxTopCenter from '@tabler/icons-react/dist/esm/icons/IconAlignBoxTopCenter.mjs'
import IconArrowsExchange from '@tabler/icons-react/dist/esm/icons/IconArrowsExchange.mjs'
import IconArrowsHorizontal from '@tabler/icons-react/dist/esm/icons/IconArrowsHorizontal.mjs'
import IconArrowsVertical from '@tabler/icons-react/dist/esm/icons/IconArrowsVertical.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconCopyPlus from '@tabler/icons-react/dist/esm/icons/IconCopyPlus.mjs'
import IconEdit from '@tabler/icons-react/dist/esm/icons/IconEdit.mjs'
import IconGitBranch from '@tabler/icons-react/dist/esm/icons/IconGitBranch.mjs'
import IconLayersSelected from '@tabler/icons-react/dist/esm/icons/IconLayersSelected.mjs'
import IconLayout from '@tabler/icons-react/dist/esm/icons/IconLayout.mjs'
import IconPin from '@tabler/icons-react/dist/esm/icons/IconPin.mjs'
import IconPinnedOff from '@tabler/icons-react/dist/esm/icons/IconPinnedOff.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconStackBack from '@tabler/icons-react/dist/esm/icons/IconStackBack.mjs'
import IconStackFront from '@tabler/icons-react/dist/esm/icons/IconStackFront.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type JSX,
  type KeyboardEvent
} from 'react'

import { useI18n } from '../../app/locale'

const VIEWPORT_INSET = 12

export type OpenFlowKitContextMenuState = {
  type: 'pane' | 'node' | 'edge' | 'multi'
  x: number
  y: number
  nodeId?: string
  edgeId?: string
  selectedCount?: number
}

export type OpenFlowKitMenuAction =
  | 'add'
  | 'add-connected'
  | 'arrange'
  | 'copy'
  | 'paste'
  | 'duplicate'
  | 'edit'
  | 'reverse'
  | 'pin'
  | 'unpin'
  | 'front'
  | 'back'
  | 'group'
  | 'delete'
  | 'align-left'
  | 'align-center'
  | 'align-right'
  | 'align-top'
  | 'align-middle'
  | 'align-bottom'
  | 'distribute-horizontal'
  | 'distribute-vertical'

export function clampOpenFlowKitMenuPosition({
  requested,
  menuSize,
  viewport
}: {
  requested: { x: number; y: number }
  menuSize: { width: number; height: number }
  viewport: { width: number; height: number }
}): { x: number; y: number } {
  const maxX = Math.max(VIEWPORT_INSET, viewport.width - menuSize.width - VIEWPORT_INSET)
  const maxY = Math.max(VIEWPORT_INSET, viewport.height - menuSize.height - VIEWPORT_INSET)
  return {
    x: Math.min(Math.max(requested.x, VIEWPORT_INSET), maxX),
    y: Math.min(Math.max(requested.y, VIEWPORT_INSET), maxY)
  }
}

export function OpenFlowKitContextMenu({
  state,
  canPaste,
  canAddConnected,
  canGroup,
  pinned,
  onAction,
  onClose
}: {
  state: OpenFlowKitContextMenuState
  canPaste: boolean
  canAddConnected: boolean
  canGroup: boolean
  pinned: boolean
  onAction(action: OpenFlowKitMenuAction): void
  onClose(): void
}): JSX.Element {
  const { t } = useI18n()
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState({ x: state.x, y: state.y })

  useEffect(() => {
    setPosition({ x: state.x, y: state.y })
  }, [state.x, state.y, state.type])

  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    const bounds = menu.getBoundingClientRect()
    setPosition(clampOpenFlowKitMenuPosition({
      requested: { x: state.x, y: state.y },
      menuSize: bounds,
      viewport: { width: window.innerWidth, height: window.innerHeight }
    }))
    menu.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')
      ?.focus({ preventScroll: true })
  }, [state.x, state.y, state.type])

  useEffect(() => {
    const closeFromOutside = (event: PointerEvent): void => {
      if (!menuRef.current?.contains(event.target as Node)) onClose()
    }
    const closeFromResize = (): void => onClose()
    window.addEventListener('pointerdown', closeFromOutside)
    window.addEventListener('resize', closeFromResize)
    return () => {
      window.removeEventListener('pointerdown', closeFromOutside)
      window.removeEventListener('resize', closeFromResize)
    }
  }, [onClose])

  const run = (action: OpenFlowKitMenuAction): void => {
    onAction(action)
    onClose()
  }
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(
      'button[role="menuitem"]:not(:disabled)'
    )]
    if (items.length === 0) return
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    const nextIndex = event.key === 'ArrowDown'
      ? (index + 1 + items.length) % items.length
      : event.key === 'ArrowUp'
        ? (index - 1 + items.length) % items.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : null
    if (nextIndex === null) return
    event.preventDefault()
    items[nextIndex].focus()
  }

  return (
    <div
      ref={menuRef}
      className="openFlowKitContextMenu"
      style={{ left: position.x, top: position.y }}
      role="menu"
      aria-label={t('mermaidEditor.contextMenu')}
      onKeyDown={handleKeyDown}
    >
      {state.type === 'pane' ? (
        <>
          <MenuItem icon={IconPlus} label={t('mermaidEditor.addNode')} onClick={() => run('add')} />
          <MenuItem
            icon={IconCopyPlus}
            label={t('mermaidEditor.pasteNodes')}
            disabled={!canPaste}
            onClick={() => run('paste')}
          />
          <MenuDivider />
          <MenuItem icon={IconLayout} label={t('mermaidEditor.autoLayout')} onClick={() => run('arrange')} />
        </>
      ) : null}
      {state.type === 'node' ? (
        <>
          {canAddConnected ? (
            <MenuItem icon={IconGitBranch} label={t('mermaidEditor.addConnectedNode')} onClick={() => run('add-connected')} />
          ) : null}
          <MenuItem icon={IconEdit} label={t('mermaidEditor.editNode')} onClick={() => run('edit')} />
          <MenuItem icon={IconCopy} label={t('mermaidEditor.copyNodes')} onClick={() => run('copy')} />
          <MenuItem icon={IconCopyPlus} label={t('mermaidEditor.duplicateNodes')} onClick={() => run('duplicate')} />
          <MenuItem
            icon={pinned ? IconPinnedOff : IconPin}
            label={pinned ? t('mermaidEditor.unpinNode') : t('mermaidEditor.pinNode')}
            onClick={() => run(pinned ? 'unpin' : 'pin')}
          />
          <MenuDivider />
          <MenuItem icon={IconStackFront} label={t('mermaidEditor.bringToFront')} onClick={() => run('front')} />
          <MenuItem icon={IconStackBack} label={t('mermaidEditor.sendToBack')} onClick={() => run('back')} />
          <MenuDivider />
          <MenuItem danger icon={IconTrash} label={t('mermaidEditor.deleteSelection')} onClick={() => run('delete')} />
        </>
      ) : null}
      {state.type === 'edge' ? (
        <>
          <MenuItem icon={IconEdit} label={t('mermaidEditor.editConnection')} onClick={() => run('edit')} />
          <MenuItem icon={IconArrowsExchange} label={t('mermaidEditor.reverseConnection')} onClick={() => run('reverse')} />
          <MenuDivider />
          <MenuItem danger icon={IconTrash} label={t('mermaidEditor.deleteConnection')} onClick={() => run('delete')} />
        </>
      ) : null}
      {state.type === 'multi' ? (
        <>
          <div className="openFlowKitContextMenuLabel">
            {t('mermaidEditor.itemsSelected', { count: state.selectedCount ?? 0 })}
          </div>
          <MenuItem icon={IconCopy} label={t('mermaidEditor.copyNodes')} onClick={() => run('copy')} />
          <MenuItem icon={IconCopyPlus} label={t('mermaidEditor.duplicateNodes')} onClick={() => run('duplicate')} />
          <MenuDivider />
          <div className="openFlowKitContextMenuLabel">{t('mermaidEditor.align')}</div>
          <div className="openFlowKitContextMenuGrid">
            <MenuIcon icon={IconAlignBoxLeftMiddle} label={t('mermaidEditor.alignLeft')} onClick={() => run('align-left')} />
            <MenuIcon icon={IconAlignBoxCenterMiddle} label={t('mermaidEditor.alignCenter')} onClick={() => run('align-center')} />
            <MenuIcon icon={IconAlignBoxRightMiddle} label={t('mermaidEditor.alignRight')} onClick={() => run('align-right')} />
            <MenuIcon icon={IconAlignBoxTopCenter} label={t('mermaidEditor.alignTop')} onClick={() => run('align-top')} />
            <MenuIcon icon={IconAlignBoxCenterMiddle} label={t('mermaidEditor.alignMiddle')} onClick={() => run('align-middle')} />
            <MenuIcon icon={IconAlignBoxBottomCenter} label={t('mermaidEditor.alignBottom')} onClick={() => run('align-bottom')} />
          </div>
          <MenuItem icon={IconArrowsHorizontal} label={t('mermaidEditor.distributeHorizontal')} onClick={() => run('distribute-horizontal')} />
          <MenuItem icon={IconArrowsVertical} label={t('mermaidEditor.distributeVertical')} onClick={() => run('distribute-vertical')} />
          {canGroup ? (
            <MenuItem icon={IconLayersSelected} label={t('mermaidEditor.groupSelection')} onClick={() => run('group')} />
          ) : null}
          <MenuDivider />
          <MenuItem danger icon={IconTrash} label={t('mermaidEditor.deleteSelection')} onClick={() => run('delete')} />
        </>
      ) : null}
    </div>
  )
}

function MenuItem({
  icon: Icon,
  label,
  danger = false,
  disabled = false,
  onClick
}: {
  icon: ComponentType<{ size?: number; stroke?: number }>
  label: string
  danger?: boolean
  disabled?: boolean
  onClick(): void
}): JSX.Element {
  return (
    <button
      className="openFlowKitContextMenuItem"
      data-danger={danger ? 'true' : undefined}
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={16} stroke={1.75} />
      <span>{label}</span>
    </button>
  )
}

function MenuIcon({
  icon: Icon,
  label,
  onClick
}: {
  icon: ComponentType<{ size?: number; stroke?: number }>
  label: string
  onClick(): void
}): JSX.Element {
  return (
    <button type="button" role="menuitem" aria-label={label} title={label} onClick={onClick}>
      <Icon size={16} stroke={1.75} />
    </button>
  )
}

function MenuDivider(): JSX.Element {
  return <div className="openFlowKitContextMenuDivider" role="separator" />
}
