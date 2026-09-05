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
import { createPortal } from 'react-dom'
import IconArrowDown from '@tabler/icons-react/dist/esm/icons/IconArrowDown.mjs'
import IconArrowUp from '@tabler/icons-react/dist/esm/icons/IconArrowUp.mjs'
import IconClipboard from '@tabler/icons-react/dist/esm/icons/IconClipboard.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconCopyPlus from '@tabler/icons-react/dist/esm/icons/IconCopyPlus.mjs'
import IconCut from '@tabler/icons-react/dist/esm/icons/IconCut.mjs'
import IconFilePlus from '@tabler/icons-react/dist/esm/icons/IconFilePlus.mjs'
import IconHeading from '@tabler/icons-react/dist/esm/icons/IconHeading.mjs'
import IconSection from '@tabler/icons-react/dist/esm/icons/IconSection.mjs'
import IconSeparatorHorizontal from '@tabler/icons-react/dist/esm/icons/IconSeparatorHorizontal.mjs'
import IconSelectAll from '@tabler/icons-react/dist/esm/icons/IconSelectAll.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import IconTimelineEventPlus from '@tabler/icons-react/dist/esm/icons/IconTimelineEventPlus.mjs'
import type {
  SlideConstructorInsertion,
  SlideInsertionKind
} from '@tylina/document-intelligence'

import { useI18n } from '../app/locale'

export function SlidesInsertMenu({
  anchor,
  constructors,
  constructorStage,
  kinds,
  menuRef,
  restoreFocusTo,
  visibleBoundaryRef,
  onChoose,
  onChooseConstructor,
  onClose
}: {
  anchor: { x: number; y: number }
  constructors: SlideConstructorInsertion[]
  constructorStage: 'idle' | 'loading' | 'ready' | 'error'
  kinds: SlideInsertionKind[]
  menuRef: RefObject<HTMLDivElement | null>
  restoreFocusTo: RefObject<HTMLElement | null>
  visibleBoundaryRef: RefObject<HTMLElement | null>
  onChoose: (kind: SlideInsertionKind) => void
  onChooseConstructor: (constructor: SlideConstructorInsertion) => void
  onClose: () => void
}): JSX.Element {
  const { t } = useI18n()
  const position = useClampedContextMenuPosition({
    contentKey: `${constructorStage}\u0000${kinds.join('\u0000')}\u0000${constructors
      .map((constructor) => constructor.label)
      .join('\u0000')}`,
    menuRef,
    visibleBoundaryRef,
    x: anchor.x,
    y: anchor.y
  })
  const handleKeyDown = useMenuKeyboard({ menuRef, restoreFocusTo, onClose })
  const closeAndRestore = (): void => {
    onClose()
    restoreFocusTo.current?.focus()
  }
  return createPortal(
    <div
      aria-label={t('slides.add')}
      className="slidesSidebarMenu slidesSidebarInsertMenu"
      onKeyDown={handleKeyDown}
      ref={menuRef}
      role="menu"
      style={{ position: 'fixed', ...position }}
    >
      {kinds.map((kind) => {
        const Icon = kind === 'section'
          ? IconSection
          : kind === 'subsection'
            ? IconHeading
            : kind === 'dividedSlide'
              ? IconSeparatorHorizontal
              : IconFilePlus
        return (
          <button
            data-slide-insertion-kind={kind}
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
          data-slide-constructor={constructor.label}
          key={`${constructor.label}\u0000${constructor.source}`}
          onClick={() => { onChooseConstructor(constructor); closeAndRestore() }}
          role="menuitem"
          type="button"
        >
          <IconFilePlus aria-hidden="true" size={16} stroke={1.8} />
          <span>{constructor.label}</span>
        </button>
      ))}
    </div>,
    document.body
  )
}

function slideInsertionLabelKey(
  kind: SlideInsertionKind
):
  | 'slides.insert.section'
  | 'slides.insert.subsection'
  | 'slides.insert.dividedSlide'
  | 'slides.insert.slide' {
  if (kind === 'section') return 'slides.insert.section'
  if (kind === 'subsection') return 'slides.insert.subsection'
  if (kind === 'dividedSlide') return 'slides.insert.dividedSlide'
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
  canCopy,
  canCut,
  canAddSubslide,
  canDelete,
  canDuplicate,
  canInsert,
  canMoveEarlier,
  canMoveLater,
  canPaste,
  canSelectAll,
  menuRef,
  restoreFocusTo,
  state,
  visibleBoundaryRef,
  onClose,
  onCopy,
  onCut,
  onAddSubslide,
  onDuplicate,
  onDelete,
  onInsert,
  onMoveEarlier,
  onMoveLater,
  onPaste,
  onSelectAll
}: {
  canCopy: boolean
  canCut: boolean
  canAddSubslide: boolean
  canDelete: boolean
  canDuplicate: boolean
  canInsert: boolean
  canMoveEarlier: boolean
  canMoveLater: boolean
  canPaste: boolean
  canSelectAll: boolean
  menuRef: RefObject<HTMLDivElement | null>
  restoreFocusTo: RefObject<HTMLElement | null>
  state: SlideContextMenuState
  visibleBoundaryRef: RefObject<HTMLElement | null>
  onClose: () => void
  onCopy: () => void
  onCut: () => void
  onAddSubslide: () => void
  onDuplicate: () => void
  onDelete: () => void
  onInsert: (anchor: { x: number; y: number }) => void
  onMoveEarlier: () => void
  onMoveLater: () => void
  onPaste: () => void
  onSelectAll: () => void
}): JSX.Element {
  const { t } = useI18n()
  const style = useClampedContextMenuPosition({
    menuRef,
    visibleBoundaryRef,
    x: state.x,
    y: state.y
  })
  const handleKeyDown = useMenuKeyboard({ menuRef, restoreFocusTo, onClose })
  const closeAndRestore = (): void => {
    onClose()
    restoreFocusTo.current?.focus()
  }
  return createPortal(
    <div
      aria-label={state.label}
      className="slidesSidebarMenu slidesSidebarContextMenu"
      onKeyDown={handleKeyDown}
      ref={menuRef}
      role="menu"
      style={style}
    >
      <button
        data-action="cut"
        disabled={!canCut}
        onClick={() => { onCut(); closeAndRestore() }}
        role="menuitem"
        type="button"
      >
        <IconCut aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.cut')}</span>
        <span aria-hidden="true" className="slidesSidebarMenuShortcut">⌘X</span>
      </button>
      <button
        data-action="copy"
        disabled={!canCopy}
        onClick={() => { onCopy(); closeAndRestore() }}
        role="menuitem"
        type="button"
      >
        <IconCopy aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.copy')}</span>
        <span aria-hidden="true" className="slidesSidebarMenuShortcut">⌘C</span>
      </button>
      <button
        data-action="paste"
        disabled={!canPaste}
        onClick={() => { onPaste(); closeAndRestore() }}
        role="menuitem"
        type="button"
      >
        <IconClipboard aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.paste')}</span>
        <span aria-hidden="true" className="slidesSidebarMenuShortcut">⌘V</span>
      </button>
      <button
        data-action="select-all"
        disabled={!canSelectAll}
        onClick={() => { onSelectAll(); closeAndRestore() }}
        role="menuitem"
        type="button"
      >
        <IconSelectAll aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.selectAll')}</span>
        <span aria-hidden="true" className="slidesSidebarMenuShortcut">⌘A</span>
      </button>
      <span aria-hidden="true" className="slidesSidebarMenuSeparator" />
      <button
        data-action="insert"
        disabled={!canInsert}
        onClick={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect()
          onInsert({ x: bounds.right + 4, y: bounds.top })
        }}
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
        <IconCopyPlus aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.duplicate')}</span>
      </button>
      <button
        data-action="add-subslide"
        disabled={!canAddSubslide}
        onClick={() => { onAddSubslide(); closeAndRestore() }}
        role="menuitem"
        type="button"
      >
        <IconTimelineEventPlus aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.addSubslide')}</span>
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
    </div>,
    document.body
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
  contentKey,
  menuRef,
  visibleBoundaryRef,
  x,
  y
}: {
  contentKey?: string
  menuRef: RefObject<HTMLDivElement | null>
  visibleBoundaryRef: RefObject<HTMLElement | null>
  x: number
  y: number
}): { left: number; top: number } {
  const [layout, setLayout] = useState({
    width: 0,
    height: 0,
    viewportBottom: window.innerHeight
  })
  useLayoutEffect(() => {
    const measure = (): void => {
      const bounds = menuRef.current?.getBoundingClientRect()
      if (!bounds) return
      const visibleBounds = visibleBoundaryRef.current?.getBoundingClientRect()
      const next = {
        width: bounds.width,
        height: bounds.height,
        viewportBottom: Math.min(
          window.innerHeight,
          visibleBounds && visibleBounds.bottom > 0
            ? visibleBounds.bottom
            : window.innerHeight
        )
      }
      setLayout((current) =>
        current.width === next.width &&
        current.height === next.height &&
        current.viewportBottom === next.viewportBottom
          ? current
          : next
      )
    }
    measure()
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(measure)
    if (menuRef.current) resizeObserver?.observe(menuRef.current)
    window.addEventListener('resize', measure)
    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [contentKey, menuRef, visibleBoundaryRef, x, y])
  return useMemo(() => createClampedMenuPosition({
    x,
    y,
    width: layout.width,
    height: layout.height,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    viewportBottom: layout.viewportBottom
  }), [layout.height, layout.viewportBottom, layout.width, x, y])
}

export function createClampedMenuPosition({
  x,
  y,
  width,
  height,
  viewportWidth,
  viewportHeight,
  viewportBottom = viewportHeight
}: {
  x: number
  y: number
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
  viewportBottom?: number
}): { left: number; top: number } {
  const margin = 8
  const safeBottom = Math.min(viewportHeight, viewportBottom)
  return {
    left: Math.max(margin, Math.min(x, viewportWidth - width - margin)),
    top: Math.max(margin, Math.min(y, safeBottom - height - margin))
  }
}
