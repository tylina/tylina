import { IconCopy, IconCut, IconDots } from '@tabler/icons-react'
import {
  useEffect,
  useRef,
  useState,
  type JSX,
  type PointerEvent
} from 'react'

import { useI18n } from '../app/locale'

export function DocumentSelectionOverflowMenu({
  selectionKey,
  onCopy,
  onCut,
  onPointerDown
}: {
  selectionKey: string
  onCopy?: () => void
  onCut?: () => void
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
}): JSX.Element | null {
  const { t } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLSpanElement>(null)

  useEffect(() => setIsOpen(false), [selectionKey])
  useEffect(() => {
    if (!isOpen) return
    const close = (): void => setIsOpen(false)
    const closeOutside = (event: globalThis.PointerEvent): void => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return
      close()
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') close()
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

  if (!onCopy && !onCut) return null

  const run = (action: () => void): void => {
    setIsOpen(false)
    action()
  }
  return (
    <span className="documentSelectionOverflowControl" ref={rootRef}>
      <button
        type="button"
        className="documentSelectionOverflowButton"
        data-selection-action="more"
        aria-label={t('selection.more')}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        title={t('selection.more')}
        onPointerDown={onPointerDown}
        onClick={() => setIsOpen((open) => !open)}
      >
        <IconDots size={15} stroke={1.8} />
      </button>
      {isOpen ? (
        <span className="documentSelectionOverflowMenu" role="menu">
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
        </span>
      ) : null}
    </span>
  )
}

function SelectionOverflowAction({
  action,
  icon,
  label,
  onPointerDown,
  onClick
}: {
  action: 'copy' | 'cut'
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
