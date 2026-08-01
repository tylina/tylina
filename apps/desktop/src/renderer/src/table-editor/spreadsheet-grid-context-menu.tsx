import {
  useLayoutEffect,
  useRef,
  type JSX,
  type KeyboardEvent
} from 'react'
import IconArrowDown from '@tabler/icons-react/dist/esm/icons/IconArrowDown.mjs'
import IconArrowMerge from '@tabler/icons-react/dist/esm/icons/IconArrowMerge.mjs'
import IconArrowRight from '@tabler/icons-react/dist/esm/icons/IconArrowRight.mjs'
import IconArrowsSplit from '@tabler/icons-react/dist/esm/icons/IconArrowsSplit.mjs'
import IconColumns3 from '@tabler/icons-react/dist/esm/icons/IconColumns3.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconCut from '@tabler/icons-react/dist/esm/icons/IconCut.mjs'
import IconEraser from '@tabler/icons-react/dist/esm/icons/IconEraser.mjs'
import IconLayoutRows from '@tabler/icons-react/dist/esm/icons/IconLayoutRows.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'

import { useI18n } from '../app/locale'

export interface TableGridContextMenuState {
  x: number
  y: number
}

export function TableGridContextMenu({
  state,
  editable,
  structureEditable,
  canMerge,
  canSplit,
  canRemoveRow,
  canRemoveColumn,
  canAddRow,
  canAddColumn,
  canFillDown,
  canFillRight,
  onClose,
  onCopy,
  onCut,
  onClear,
  onFillDown,
  onFillRight,
  onMerge,
  onSplit,
  onAddRow,
  onRemoveRow,
  onAddColumn,
  onRemoveColumn
}: {
  state: TableGridContextMenuState
  editable: boolean
  structureEditable: boolean
  canMerge: boolean
  canSplit: boolean
  canRemoveRow: boolean
  canRemoveColumn: boolean
  canAddRow: boolean
  canAddColumn: boolean
  canFillDown: boolean
  canFillRight: boolean
  onClose(): void
  onCopy(): void
  onCut(): void
  onClear(): void
  onFillDown(): void
  onFillRight(): void
  onMerge(): void
  onSplit(): void
  onAddRow(): void
  onRemoveRow(): void
  onAddColumn(): void
  onRemoveColumn(): void
}): JSX.Element {
  const { t } = useI18n()
  const menuRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    const bounds = menu.getBoundingClientRect()
    const left = clamp(state.x, 8, window.innerWidth - bounds.width - 8)
    const top = clamp(state.y, 8, window.innerHeight - bounds.height - 8)
    menu.style.left = `${left}px`
    menu.style.top = `${top}px`
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [state])

  return (
    <div
      ref={menuRef}
      className="tableEditorContextMenu"
      role="menu"
      aria-label={t('tableEditor.cellContextMenu')}
      style={{ left: state.x, top: state.y }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => handleContextMenuKeyDown(event, onClose)}
    >
      <TableGridMenuButton
        action="copy"
        icon={<IconCopy size={15} stroke={1.8} />}
        label={t('menu.copy')}
        shortcut="⌘C"
        onClick={onCopy}
      />
      <TableGridMenuButton
        action="cut"
        icon={<IconCut size={15} stroke={1.8} />}
        label={t('menu.cut')}
        shortcut="⌘X"
        disabled={!editable}
        onClick={onCut}
      />
      <TableGridMenuButton
        action="clear"
        icon={<IconEraser size={15} stroke={1.8} />}
        label={t('tableEditor.clearContents')}
        shortcut="⌫"
        disabled={!editable}
        onClick={onClear}
      />
      {canFillDown || canFillRight ? (
        <div className="tableEditorContextMenuGrid" role="group">
          <TableGridMenuButton
            action="fill-down"
            icon={<IconArrowDown size={15} stroke={1.8} />}
            label={t('tableEditor.fillDown')}
            shortcut="⌘D"
            disabled={!editable || !canFillDown}
            onClick={onFillDown}
          />
          <TableGridMenuButton
            action="fill-right"
            icon={<IconArrowRight size={15} stroke={1.8} />}
            label={t('tableEditor.fillRight')}
            shortcut="⌘R"
            disabled={!editable || !canFillRight}
            onClick={onFillRight}
          />
        </div>
      ) : null}
      <div role="separator" />
      <div className="tableEditorContextMenuGrid" role="group">
        <TableGridMenuButton
          action="merge"
          icon={<IconArrowMerge size={15} stroke={1.8} />}
          label={t('tableEditor.merge')}
          disabled={!structureEditable || !canMerge}
          onClick={onMerge}
        />
        <TableGridMenuButton
          action="split"
          icon={<IconArrowsSplit size={15} stroke={1.8} />}
          label={t('tableEditor.split')}
          disabled={!structureEditable || !canSplit}
          onClick={onSplit}
        />
      </div>
      <div role="separator" />
      <div className="tableEditorContextMenuGrid" role="group">
        <TableGridMenuButton
          action="insert-row"
          icon={<IconLayoutRows size={15} stroke={1.8} />}
          label={t('tableEditor.insertRowShort')}
          disabled={!structureEditable || !canAddRow}
          onClick={onAddRow}
        />
        <TableGridMenuButton
          action="delete-row"
          icon={<IconTrash size={15} stroke={1.8} />}
          label={t('tableEditor.deleteRowShort')}
          disabled={!structureEditable || !canRemoveRow}
          onClick={onRemoveRow}
        />
        <TableGridMenuButton
          action="insert-column"
          icon={<IconColumns3 size={15} stroke={1.8} />}
          label={t('tableEditor.insertColumnShort')}
          disabled={!structureEditable || !canAddColumn}
          onClick={onAddColumn}
        />
        <TableGridMenuButton
          action="delete-column"
          icon={<IconTrash size={15} stroke={1.8} />}
          label={t('tableEditor.deleteColumnShort')}
          disabled={!structureEditable || !canRemoveColumn}
          onClick={onRemoveColumn}
        />
      </div>
    </div>
  )
}

function TableGridMenuButton({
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
  onClick(): void
}): JSX.Element {
  return (
    <button
      type="button"
      role="menuitem"
      data-table-grid-action={action}
      disabled={disabled}
      onClick={onClick}
    >
      <span aria-hidden="true">{icon}</span>
      <span>{label}</span>
      {shortcut ? <kbd>{shortcut}</kbd> : null}
    </button>
  )
}

function handleContextMenuKeyDown(
  event: KeyboardEvent<HTMLDivElement>,
  onClose: () => void
): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    onClose()
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const buttons = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
  )
  if (buttons.length === 0) return
  event.preventDefault()
  const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const offset = event.key === 'ArrowDown' ? 1 : -1
  buttons[(current + offset + buttons.length) % buttons.length]?.focus()
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value))
}
