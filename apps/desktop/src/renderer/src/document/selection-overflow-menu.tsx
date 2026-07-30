import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconCopyPlus from '@tabler/icons-react/dist/esm/icons/IconCopyPlus.mjs'
import IconCut from '@tabler/icons-react/dist/esm/icons/IconCut.mjs'
import IconDots from '@tabler/icons-react/dist/esm/icons/IconDots.mjs'
import IconIndentDecrease from '@tabler/icons-react/dist/esm/icons/IconIndentDecrease.mjs'
import IconIndentIncrease from '@tabler/icons-react/dist/esm/icons/IconIndentIncrease.mjs'
import IconListTree from '@tabler/icons-react/dist/esm/icons/IconListTree.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import {
  useEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type PointerEvent
} from 'react'

import { useI18n } from '../app/locale'

export function DocumentSelectionOverflowMenu({
  selectionKey,
  onCopy,
  onCut,
  onIndent,
  onOutdent,
  onShowInNodes,
  onDuplicateBelow,
  onInsertBelow,
  onDeleteBlock,
  onPointerDown
}: {
  selectionKey: string
  onCopy?: () => void
  onCut?: () => void
  onIndent?: () => void
  onOutdent?: () => void
  onShowInNodes?: () => void
  onDuplicateBelow?: () => void
  onInsertBelow?: () => void
  onDeleteBlock?: () => void
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
}): JSX.Element | null {
  const { t } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLSpanElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLSpanElement>(null)
  const pendingMenuFocusRef = useRef<'first' | 'last' | null>(null)

  useEffect(() => {
    pendingMenuFocusRef.current = null
    setIsOpen(false)
  }, [selectionKey])
  useEffect(() => {
    const pendingFocus = pendingMenuFocusRef.current
    if (!isOpen || !pendingFocus) return
    pendingMenuFocusRef.current = null
    const buttons = menuButtons(menuRef.current)
    const button = pendingFocus === 'first' ? buttons[0] : buttons.at(-1)
    button?.focus({ preventScroll: true })
  }, [isOpen])
  useEffect(() => {
    if (!isOpen) return
    const close = (): void => setIsOpen(false)
    const closeOutside = (event: globalThis.PointerEvent): void => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return
      close()
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
      triggerRef.current?.focus({ preventScroll: true })
    }
    window.addEventListener('pointerdown', closeOutside, true)
    window.addEventListener('keydown', closeOnEscape, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('keydown', closeOnEscape, true)
      window.removeEventListener('blur', close)
    }
  }, [isOpen])

  if (
    !onCopy &&
    !onCut &&
    !onIndent &&
    !onOutdent &&
    !onShowInNodes &&
    !onDuplicateBelow &&
    !onInsertBelow &&
    !onDeleteBlock
  ) return null

  const run = (action: () => void): void => {
    setIsOpen(false)
    action()
  }
  const openFromKeyboard = (focus: 'first' | 'last'): void => {
    if (isOpen) {
      const buttons = menuButtons(menuRef.current)
      const button = focus === 'first' ? buttons[0] : buttons.at(-1)
      button?.focus({ preventScroll: true })
      return
    }
    pendingMenuFocusRef.current = focus
    setIsOpen(true)
  }
  return (
    <span className="documentSelectionOverflowControl" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="documentSelectionOverflowButton"
        data-selection-action="more"
        aria-label={t('selection.more')}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        title={t('selection.more')}
        onPointerDown={onPointerDown}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          event.stopPropagation()
          openFromKeyboard(event.key === 'ArrowDown' ? 'first' : 'last')
        }}
        onClick={(event) => {
          if (!isOpen && event.detail === 0) pendingMenuFocusRef.current = 'first'
          setIsOpen((open) => !open)
        }}
      >
        <IconDots size={15} stroke={1.8} />
      </button>
      {isOpen ? (
        <span
          ref={menuRef}
          className="documentSelectionOverflowMenu"
          role="menu"
          aria-label={t('selection.more')}
          onKeyDown={handleMenuKeyDown}
        >
          {onCopy ? (
            <SelectionOverflowAction
              action="copy"
              icon={<IconCopy size={15} stroke={1.8} />}
              label={t('menu.copy')}
              onPointerDown={onPointerDown}
              onClick={() => run(onCopy)}
            />
          ) : null}
          {onCut ? (
            <SelectionOverflowAction
              action="cut"
              icon={<IconCut size={15} stroke={1.8} />}
              label={t('menu.cut')}
              onPointerDown={onPointerDown}
              onClick={() => run(onCut)}
            />
          ) : null}
          {onShowInNodes ? (
            <>
              <span className="documentSelectionOverflowDivider" role="separator" />
              <SelectionOverflowAction
                action="show-in-nodes"
                icon={<IconListTree size={15} stroke={1.8} />}
                label={t('selection.showInNodes')}
                onPointerDown={onPointerDown}
                onClick={() => run(onShowInNodes)}
              />
            </>
          ) : null}
          {onIndent || onOutdent ? (
            <span className="documentSelectionOverflowDivider" role="separator" />
          ) : null}
          {onOutdent ? (
            <SelectionOverflowAction
              action="outdent"
              icon={<IconIndentDecrease size={15} stroke={1.8} />}
              label={t('documentContext.outdent')}
              onPointerDown={onPointerDown}
              onClick={() => run(onOutdent)}
            />
          ) : null}
          {onIndent ? (
            <SelectionOverflowAction
              action="indent"
              icon={<IconIndentIncrease size={15} stroke={1.8} />}
              label={t('documentContext.indent')}
              onPointerDown={onPointerDown}
              onClick={() => run(onIndent)}
            />
          ) : null}
          {onDuplicateBelow || onInsertBelow || onDeleteBlock ? (
            <span className="documentSelectionOverflowDivider" role="separator" />
          ) : null}
          {onDuplicateBelow ? (
            <SelectionOverflowAction
              action="duplicate-below"
              icon={<IconCopyPlus size={15} stroke={1.8} />}
              label={t('nodes.duplicateBelow')}
              onPointerDown={onPointerDown}
              onClick={() => run(onDuplicateBelow)}
            />
          ) : null}
          {onInsertBelow ? (
            <SelectionOverflowAction
              action="insert-below"
              icon={<IconPlus size={15} stroke={1.8} />}
              label={t('documentContext.insertBelow')}
              onPointerDown={onPointerDown}
              onClick={() => run(onInsertBelow)}
            />
          ) : null}
          {onDeleteBlock ? (
            <SelectionOverflowAction
              action="delete-block"
              icon={<IconTrash size={15} stroke={1.8} />}
              label={t('documentContext.delete')}
              onPointerDown={onPointerDown}
              onClick={() => run(onDeleteBlock)}
            />
          ) : null}
        </span>
      ) : null}
    </span>
  )
}

function menuButtons(menu: HTMLSpanElement | null): HTMLButtonElement[] {
  return menu
    ? Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
    : []
}

function handleMenuKeyDown(event: KeyboardEvent<HTMLSpanElement>): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  event.stopPropagation()
  const buttons = menuButtons(event.currentTarget)
  if (buttons.length === 0) return
  const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)
  const nextIndex = event.key === 'Home'
    ? 0
    : event.key === 'End'
      ? buttons.length - 1
      : event.key === 'ArrowDown'
        ? (currentIndex + 1 + buttons.length) % buttons.length
        : (currentIndex - 1 + buttons.length) % buttons.length
  buttons[nextIndex]?.focus({ preventScroll: true })
}

function SelectionOverflowAction({
  action,
  icon,
  label,
  onPointerDown,
  onClick
}: {
  action:
    | 'copy'
    | 'cut'
    | 'show-in-nodes'
    | 'indent'
    | 'outdent'
    | 'duplicate-below'
    | 'insert-below'
    | 'delete-block'
  icon: JSX.Element
  label: string
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      role="menuitem"
      data-selection-overflow-action={action}
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      {icon}
      <strong>{label}</strong>
    </button>
  )
}
