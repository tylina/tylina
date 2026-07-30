import { useLayoutEffect } from 'react'
import type { JSX, KeyboardEvent, RefObject } from 'react'
import IconArrowDown from '@tabler/icons-react/dist/esm/icons/IconArrowDown.mjs'
import IconArrowLeft from '@tabler/icons-react/dist/esm/icons/IconArrowLeft.mjs'
import IconArrowRight from '@tabler/icons-react/dist/esm/icons/IconArrowRight.mjs'
import IconArrowUp from '@tabler/icons-react/dist/esm/icons/IconArrowUp.mjs'
import IconClipboardCopy from '@tabler/icons-react/dist/esm/icons/IconClipboardCopy.mjs'
import IconCopyPlus from '@tabler/icons-react/dist/esm/icons/IconCopyPlus.mjs'
import IconEdit from '@tabler/icons-react/dist/esm/icons/IconEdit.mjs'
import IconFocusCentered from '@tabler/icons-react/dist/esm/icons/IconFocusCentered.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconSubtask from '@tabler/icons-react/dist/esm/icons/IconSubtask.mjs'
import type { DocumentNode } from '@tylina/document-intelligence'

import { useI18n } from '../app/locale'
import type { DocumentNodeMoveRequest } from './use-document-nodes-controller'
import type { DocumentNodeHierarchyRequest } from './use-document-node-hierarchy-controller'
import { isListDocumentNode } from './document-node-tree-model'

export interface DocumentNodeContextMenuState {
  x: number
  y: number
  node: DocumentNode
  parentNode: DocumentNode | null
  previousNode: DocumentNode | null
  nextNode: DocumentNode | null
}

export function DocumentNodeContextMenu({
  menuRef,
  state,
  busy,
  onClose,
  onCopy,
  onDuplicateBelow,
  onNavigate,
  onOpenInLens,
  onInsertBelow,
  onMove,
  onChangeHierarchy
}: {
  menuRef: RefObject<HTMLDivElement | null>
  state: DocumentNodeContextMenuState
  busy: boolean
  onClose: (options?: { restoreFocus?: boolean }) => void
  onCopy: (node: DocumentNode) => void
  onDuplicateBelow: (node: DocumentNode) => void
  onNavigate: (node: DocumentNode) => void
  onOpenInLens: (node: DocumentNode) => void
  onInsertBelow: (node: DocumentNode) => void
  onMove: (
    node: DocumentNode,
    target: DocumentNode,
    position: DocumentNodeMoveRequest['position']
  ) => void
  onChangeHierarchy: (
    node: DocumentNode,
    direction: DocumentNodeHierarchyRequest['direction']
  ) => void
}): JSX.Element {
  const { t } = useI18n()
  const { node, parentNode, previousNode, nextNode } = state
  const nodeName = node.preview || t(
    `nodes.kind.${node.kind}` as Parameters<typeof t>[0]
  )
  const canMoveUp = Boolean(
    !busy && node.movable && previousNode?.movable && previousNode.moveScope === node.moveScope
  )
  const canMoveDown = Boolean(
    !busy && node.movable && nextNode?.movable && nextNode.moveScope === node.moveScope
  )
  const listNode = isListDocumentNode(node)
  const canIndent = Boolean(
    !busy && node.movable && previousNode?.movable &&
    previousNode.moveScope === node.moveScope && isListDocumentNode(previousNode)
  )
  const canOutdent = Boolean(
    !busy && node.movable && parentNode && isListDocumentNode(parentNode)
  )

  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    const bounds = menu.getBoundingClientRect()
    const viewportWidth = window.innerWidth || state.x + bounds.width + 8
    const viewportHeight = window.innerHeight || state.y + bounds.height + 8
    menu.style.left = `${clamp(state.x, 8, viewportWidth - bounds.width - 8)}px`
    menu.style.top = `${clamp(state.y, 8, viewportHeight - bounds.height - 8)}px`
    const frame = window.requestAnimationFrame(() => {
      menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [menuRef, state])

  const run = (action: () => void): void => {
    action()
    onClose()
  }

  return (
    <div
      ref={menuRef}
      className="workspaceContextMenu documentNodeContextMenu"
      data-document-node-menu
      role="menu"
      aria-label={t('nodes.actionsFor', { name: nodeName })}
      style={{ left: state.x, top: state.y }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={handleMenuKeyDown(() => onClose({ restoreFocus: true }))}
    >
      <div className="documentNodeContextMenuLabel" role="presentation">
        {nodeName}
      </div>
      <DocumentNodeMenuButton
        action="duplicate-below"
        disabled={busy || !node.duplicable}
        icon={<IconCopyPlus size={15} stroke={1.8} />}
        label={t('nodes.duplicateBelow')}
        onClick={() => run(() => onDuplicateBelow(node))}
      />
      <DocumentNodeMenuButton
        action="copy-source"
        icon={<IconClipboardCopy size={15} stroke={1.8} />}
        label={t('nodes.copySource')}
        onClick={() => run(() => onCopy(node))}
      />
      <DocumentNodeMenuButton
        action="select"
        icon={<IconFocusCentered size={15} stroke={1.8} />}
        label={t('nodes.selectNode')}
        onClick={() => run(() => onNavigate(node))}
      />
      <DocumentNodeMenuButton
        action="open-lens"
        disabled={busy}
        icon={<IconEdit size={15} stroke={1.8} />}
        label={t('nodes.openLens')}
        onClick={() => run(() => onOpenInLens(node))}
      />
      {parentNode ? (
        <DocumentNodeMenuButton
          action="select-parent"
          icon={<IconSubtask size={15} stroke={1.8} />}
          label={t('nodes.selectParent')}
          shortcut={listNode ? undefined : '⌥←'}
          onClick={() => run(() => onNavigate(parentNode))}
        />
      ) : null}
      <div className="workspaceContextMenuSeparator" role="separator" />
      <DocumentNodeMenuButton
        action="insert-below"
        disabled={busy || !node.insertableBelow}
        icon={<IconPlus size={15} stroke={1.8} />}
        label={t('nodes.addBelowShort')}
        shortcut="⌥↵"
        onClick={() => run(() => onInsertBelow(node))}
      />
      {listNode ? (
        <>
          <DocumentNodeMenuButton
            action="indent"
            disabled={!canIndent}
            icon={<IconArrowRight size={15} stroke={1.8} />}
            label={t('nodes.indent')}
            shortcut="⌥→"
            onClick={() => run(() => onChangeHierarchy(node, 'indent'))}
          />
          <DocumentNodeMenuButton
            action="outdent"
            disabled={!canOutdent}
            icon={<IconArrowLeft size={15} stroke={1.8} />}
            label={t('nodes.outdent')}
            shortcut="⌥←"
            onClick={() => run(() => onChangeHierarchy(node, 'outdent'))}
          />
        </>
      ) : null}
      <DocumentNodeMenuButton
        action="move-up"
        disabled={!canMoveUp}
        icon={<IconArrowUp size={15} stroke={1.8} />}
        label={t('nodes.moveUpShort')}
        shortcut="⌥↑"
        onClick={() => previousNode && run(() => onMove(node, previousNode, 'before'))}
      />
      <DocumentNodeMenuButton
        action="move-down"
        disabled={!canMoveDown}
        icon={<IconArrowDown size={15} stroke={1.8} />}
        label={t('nodes.moveDownShort')}
        shortcut="⌥↓"
        onClick={() => nextNode && run(() => onMove(node, nextNode, 'after'))}
      />
    </div>
  )
}

function DocumentNodeMenuButton({
  action,
  icon,
  label,
  shortcut,
  disabled = false,
  onClick
}: {
  action: string
  icon: JSX.Element
  label: string
  shortcut?: string
  disabled?: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      className="workspaceContextMenuButton documentNodeContextMenuButton"
      data-node-action={action}
      disabled={disabled}
      role="menuitem"
      type="button"
      onClick={onClick}
    >
      <span className="workspaceContextMenuIcon" aria-hidden="true">{icon}</span>
      <span>{label}</span>
      {shortcut ? <kbd>{shortcut}</kbd> : null}
    </button>
  )
}

function handleMenuKeyDown(onClose: () => void) {
  return (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    )
    if (buttons.length === 0) return
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? buttons.length - 1
        : event.key === 'ArrowDown'
          ? (currentIndex + 1 + buttons.length) % buttons.length
          : (currentIndex - 1 + buttons.length) % buttons.length
    buttons[nextIndex]?.focus()
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(value, Math.max(minimum, maximum)))
}
