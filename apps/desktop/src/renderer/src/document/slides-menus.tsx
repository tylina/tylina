import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type RefObject
} from 'react'
import IconArrowDown from '@tabler/icons-react/dist/esm/icons/IconArrowDown.mjs'
import IconArrowUp from '@tabler/icons-react/dist/esm/icons/IconArrowUp.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconFilePlus from '@tabler/icons-react/dist/esm/icons/IconFilePlus.mjs'
import IconHeading from '@tabler/icons-react/dist/esm/icons/IconHeading.mjs'
import IconSection from '@tabler/icons-react/dist/esm/icons/IconSection.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import type {
  SlideConstructorInsertion,
  SlideInsertionKind
} from '@tylina/document-intelligence'

import { useI18n } from '../app/locale'

export function SlidesInsertMenu({
  constructors,
  constructorStage,
  kinds,
  menuRef,
  restoreFocusTo,
  onChoose,
  onChooseConstructor,
  onClose
}: {
  constructors: SlideConstructorInsertion[]
  constructorStage: 'idle' | 'loading' | 'ready' | 'error'
  kinds: SlideInsertionKind[]
  menuRef: RefObject<HTMLDivElement | null>
  restoreFocusTo: RefObject<HTMLElement | null>
  onChoose: (kind: SlideInsertionKind) => void
  onChooseConstructor: (constructor: SlideConstructorInsertion) => void
  onClose: () => void
}): JSX.Element {
  const { t } = useI18n()
  const handleKeyDown = useMenuKeyboard({ menuRef, restoreFocusTo, onClose })
  const closeAndRestore = (): void => {
    onClose()
    restoreFocusTo.current?.focus()
  }
  return (
    <div
      aria-label={t('slides.add')}
      className="slidesSidebarMenu slidesSidebarInsertMenu"
      onKeyDown={handleKeyDown}
      ref={menuRef}
      role="menu"
    >
      {kinds.map((kind) => {
        const Icon = kind === 'section'
          ? IconSection
          : kind === 'heading'
            ? IconHeading
            : IconFilePlus
        return (
          <button
            key={kind}
            onClick={() => { onChoose(kind); closeAndRestore() }}
            role="menuitem"
            type="button"
          >
            <Icon aria-hidden="true" size={16} stroke={1.8} />
            <span>{t(slideInsertionLabelKey(kind))}</span>
          </button>
        )
      })}
      {constructorStage === 'loading' || constructorStage === 'error' ||
      constructors.length > 0 ? (
        <span aria-hidden="true" className="slidesSidebarMenuSeparator" />
      ) : null}
      {constructorStage === 'loading' ? (
        <button className="isLoading" disabled role="menuitem" type="button">
          <span aria-hidden="true" className="slidesSidebarMenuSpinner" />
          <span>{t('slides.analyzing')}</span>
        </button>
      ) : null}
      {constructorStage === 'error' ? (
        <button disabled role="menuitem" type="button">
          <IconFilePlus aria-hidden="true" size={16} stroke={1.8} />
          <span>{t('slides.addUnavailable')}</span>
        </button>
      ) : null}
      {constructors.map((constructor) => (
        <button
          key={`${constructor.label}\u0000${constructor.source}`}
          onClick={() => { onChooseConstructor(constructor); closeAndRestore() }}
          role="menuitem"
          type="button"
        >
          <IconFilePlus aria-hidden="true" size={16} stroke={1.8} />
          <span>{constructor.label}</span>
        </button>
      ))}
    </div>
  )
}

function slideInsertionLabelKey(
  kind: SlideInsertionKind
): 'slides.insert.section' | 'slides.insert.heading' | 'slides.insert.slide' {
  if (kind === 'section') return 'slides.insert.section'
  if (kind === 'heading') return 'slides.insert.heading'
  return 'slides.insert.slide'
}

export interface SlideContextMenuState {
  x: number
  y: number
  label: string
  logicalSlideIndex: number
  pageOrdinal: number
}

export function SlidesContextMenu({
  canDelete,
  canDuplicate,
  canInsert,
  canMoveEarlier,
  canMoveLater,
  menuRef,
  restoreFocusTo,
  state,
  onClose,
  onDuplicate,
  onDelete,
  onInsert,
  onMoveEarlier,
  onMoveLater
}: {
  canDelete: boolean
  canDuplicate: boolean
  canInsert: boolean
  canMoveEarlier: boolean
  canMoveLater: boolean
  menuRef: RefObject<HTMLDivElement | null>
  restoreFocusTo: RefObject<HTMLElement | null>
  state: SlideContextMenuState
  onClose: () => void
  onDuplicate: () => void
  onDelete: () => void
  onInsert: () => void
  onMoveEarlier: () => void
  onMoveLater: () => void
}): JSX.Element {
  const { t } = useI18n()
  const style = useClampedContextMenuPosition({ menuRef, x: state.x, y: state.y })
  const handleKeyDown = useMenuKeyboard({ menuRef, restoreFocusTo, onClose })
  const closeAndRestore = (): void => {
    onClose()
    restoreFocusTo.current?.focus()
  }
  return (
    <div
      aria-label={state.label}
      className="slidesSidebarMenu slidesSidebarContextMenu"
      onKeyDown={handleKeyDown}
      ref={menuRef}
      role="menu"
      style={style}
    >
      <button
        data-action="insert"
        disabled={!canInsert}
        onClick={onInsert}
        role="menuitem"
        type="button"
      >
        <IconFilePlus aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.new')}</span>
      </button>
      <button
        data-action="duplicate"
        disabled={!canDuplicate}
        onClick={() => { onDuplicate(); closeAndRestore() }}
        role="menuitem"
        type="button"
      >
        <IconCopy aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.duplicate')}</span>
      </button>
      <span aria-hidden="true" className="slidesSidebarMenuSeparator" />
      <button
        data-action="move-earlier"
        disabled={!canMoveEarlier}
        onClick={() => { onMoveEarlier(); closeAndRestore() }}
        role="menuitem"
        type="button"
      >
        <IconArrowUp aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.moveEarlier')}</span>
      </button>
      <button
        data-action="move-later"
        disabled={!canMoveLater}
        onClick={() => { onMoveLater(); closeAndRestore() }}
        role="menuitem"
        type="button"
      >
        <IconArrowDown aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.moveLater')}</span>
      </button>
      <span aria-hidden="true" className="slidesSidebarMenuSeparator" />
      <button
        className="isDestructive"
        data-action="delete"
        disabled={!canDelete}
        onClick={() => { onDelete(); closeAndRestore() }}
        role="menuitem"
        type="button"
      >
        <IconTrash aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.delete')}</span>
      </button>
    </div>
  )
}

function useMenuKeyboard({
  menuRef,
  restoreFocusTo,
  onClose
}: {
  menuRef: RefObject<HTMLDivElement | null>
  restoreFocusTo: RefObject<HTMLElement | null>
  onClose: () => void
}): (event: KeyboardEvent<HTMLDivElement>) => void {
  const typeaheadRef = useRef({ query: '', updatedAt: 0 })
  useEffect(() => {
    enabledMenuItems(menuRef.current)[0]?.focus()
  }, [menuRef])

  return (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      restoreFocusTo.current?.focus()
      return
    }
    const items = enabledMenuItems(menuRef.current)
    if (items.length === 0) return
    const current = document.activeElement instanceof HTMLButtonElement
      ? items.indexOf(document.activeElement)
      : -1
    if (
      event.key.length === 1 && event.key.trim() &&
      !event.altKey && !event.ctrlKey && !event.metaKey
    ) {
      const now = Date.now()
      const previous = typeaheadRef.current
      let query = `${now - previous.updatedAt > 650 ? '' : previous.query}${event.key}`
        .toLocaleLowerCase()
      let match = findMenuTypeaheadMatch(items, current, query)
      if (!match && query.length > 1) {
        query = event.key.toLocaleLowerCase()
        match = findMenuTypeaheadMatch(items, current, query)
      }
      typeaheadRef.current = { query, updatedAt: now }
      if (match) {
        event.preventDefault()
        match.focus()
      }
      return
    }
    let next: number | null = null
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length
    if (event.key === 'ArrowUp') next = current < 0 ? items.length - 1 :
      (current - 1 + items.length) % items.length
    if (event.key === 'Home') next = 0
    if (event.key === 'End') next = items.length - 1
    if (next === null) return
    event.preventDefault()
    items[next]?.focus()
  }
}

function findMenuTypeaheadMatch(
  items: HTMLButtonElement[],
  current: number,
  query: string
): HTMLButtonElement | null {
  for (let step = 1; step <= items.length; step += 1) {
    const index = (Math.max(current, -1) + step) % items.length
    const label = items[index]?.textContent?.trim().toLocaleLowerCase() ?? ''
    if (label.startsWith(query)) return items[index] ?? null
  }
  return null
}

function enabledMenuItems(menu: HTMLDivElement | null): HTMLButtonElement[] {
  if (!menu) return []
  return Array.from(menu.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'))
    .filter((button) => !button.disabled)
}

function useClampedContextMenuPosition({
  menuRef,
  x,
  y
}: {
  menuRef: RefObject<HTMLDivElement | null>
  x: number
  y: number
}): { left: number; top: number } {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const bounds = menuRef.current?.getBoundingClientRect()
    if (bounds) setSize({ width: bounds.width, height: bounds.height })
  }, [menuRef, x, y])
  return useMemo(() => createClampedMenuPosition({
    x,
    y,
    width: size.width,
    height: size.height,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight
  }), [size.height, size.width, x, y])
}

export function createClampedMenuPosition({
  x,
  y,
  width,
  height,
  viewportWidth,
  viewportHeight
}: {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
}): { left: number; top: number } {
  const margin = 8
  return {
    left: Math.max(margin, Math.min(x, viewportWidth - width - margin)),
    top: Math.max(margin, Math.min(y, viewportHeight - height - margin))
  }
}
