import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject
} from 'react'
import IconArrowDown from '@tabler/icons-react/dist/esm/icons/IconArrowDown.mjs'
import IconArrowUp from '@tabler/icons-react/dist/esm/icons/IconArrowUp.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconFilePlus from '@tabler/icons-react/dist/esm/icons/IconFilePlus.mjs'
import IconHeading from '@tabler/icons-react/dist/esm/icons/IconHeading.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconSection from '@tabler/icons-react/dist/esm/icons/IconSection.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import type { SlideInsertionKind } from '@tylina/document-intelligence'

import { useI18n } from '../app/locale'
import type { SlidesWorkspaceModel } from './slides-workspace'

export type SlidesSidebarModel = SlidesWorkspaceModel

interface SlideMenuState {
  x: number
  y: number
  logicalSlideIndex: number
}

interface SlideDropState {
  logicalSlideIndex: number
  position: 'before' | 'after'
}

export function SlidesSidebar({ model }: { model: SlidesSidebarModel }): JSX.Element {
  const { t } = useI18n()
  const { navigation, inspection } = model
  const [insertMenuOpen, setInsertMenuOpen] = useState(false)
  const [slideMenu, setSlideMenu] = useState<SlideMenuState | null>(null)
  const [draggingLogicalSlide, setDraggingLogicalSlide] = useState<number | null>(null)
  const [dropTarget, setDropTarget] = useState<SlideDropState | null>(null)
  const draggingLogicalSlideRef = useRef<number | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const currentInspection = inspection?.pages.find(
    (page) => page.pageIndex === navigation.currentPage?.pageIndex
  )
  const insertionKinds = inspection?.insertions ?? []

  useEffect(() => {
    if (!insertMenuOpen && !slideMenu) return
    const close = (event: PointerEvent): void => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return
      setInsertMenuOpen(false)
      setSlideMenu(null)
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      setInsertMenuOpen(false)
      setSlideMenu(null)
    }
    const closeOnBlur = (): void => {
      setInsertMenuOpen(false)
      setSlideMenu(null)
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', closeOnEscape, true)
    window.addEventListener('blur', closeOnBlur)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', closeOnEscape, true)
      window.removeEventListener('blur', closeOnBlur)
    }
  }, [insertMenuOpen, slideMenu])

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const ordinal = navigation.currentOrdinal
    let nextOrdinal: number | null = null
    if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') nextOrdinal = ordinal - 1
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') nextOrdinal = ordinal + 1
    if (event.key === 'Home') nextOrdinal = 0
    if (event.key === 'End') nextOrdinal = navigation.pageCount - 1
    if (nextOrdinal === null) return
    event.preventDefault()
    navigation.jumpToOrdinal(nextOrdinal)
  }

  return (
    <section className="slidesSidebar" data-testid="slides-sidebar">
      <div
        aria-label={t('slides.outline')}
        className="slidesSidebarList"
        onKeyDown={handleListKeyDown}
        role="listbox"
      >
        {navigation.pages.map((page, ordinal) => {
          const pageInspection = inspection?.pages.find(
            (candidate) => candidate.pageIndex === page.pageIndex
          )
          const logicalSlide = pageInspection
            ? inspection?.logicalSlides[pageInspection.logicalSlideIndex]
            : undefined
          const overlayCount = logicalSlide
            ? logicalSlide.lastPageIndex - logicalSlide.firstPageIndex + 1
            : 1
          const movable = Boolean(model.actions && !model.busy && logicalSlide?.range)
          const dropPosition = dropTarget && dropTarget.logicalSlideIndex ===
            pageInspection?.logicalSlideIndex
            ? dropTarget.position
            : null
          return (
            <SlideThumbnail
              active={ordinal === navigation.currentOrdinal}
              dragging={draggingLogicalSlide === pageInspection?.logicalSlideIndex}
              dropPosition={dropPosition}
              key={page.pageIndex}
              logicalSlideIndex={pageInspection?.logicalSlideIndex}
              movable={movable}
              ordinal={ordinal}
              overlayIndex={pageInspection?.overlayIndex ?? 0}
              overlayCount={overlayCount}
              page={page}
              title={pageInspection?.title}
              onActivate={() => navigation.jumpToOrdinal(ordinal)}
              onDragEnd={() => {
                draggingLogicalSlideRef.current = null
                setDraggingLogicalSlide(null)
                setDropTarget(null)
              }}
              onDragLeave={(event) => {
                if (
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.contains(event.relatedTarget)
                ) return
                if (dropTarget?.logicalSlideIndex === pageInspection?.logicalSlideIndex) {
                  setDropTarget(null)
                }
              }}
              onDragOver={(event) => {
                const from = draggingLogicalSlideRef.current
                const target = pageInspection?.logicalSlideIndex
                if (from === null || target === undefined || from === target || !movable) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setDropTarget({
                  logicalSlideIndex: target,
                  position: slideDropPosition(event)
                })
              }}
              onDragStart={(event) => {
                const source = pageInspection?.logicalSlideIndex
                if (!movable || source === undefined) {
                  event.preventDefault()
                  return
                }
                draggingLogicalSlideRef.current = source
                setDraggingLogicalSlide(source)
                setDropTarget(null)
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', `tylina-slide:${source}`)
              }}
              onDrop={(event) => {
                const from = draggingLogicalSlideRef.current
                const target = pageInspection?.logicalSlideIndex
                if (from === null || target === undefined || from === target || !movable) return
                event.preventDefault()
                model.actions?.move(from, target, slideDropPosition(event))
                draggingLogicalSlideRef.current = null
                setDraggingLogicalSlide(null)
                setDropTarget(null)
              }}
              onContextMenu={(event) => {
                if (!pageInspection) return
                event.preventDefault()
                navigation.jumpToOrdinal(ordinal)
                setInsertMenuOpen(false)
                setSlideMenu({
                  x: event.clientX,
                  y: event.clientY,
                  logicalSlideIndex: pageInspection.logicalSlideIndex
                })
              }}
            />
          )
        })}
        {navigation.pageCount === 0 ? (
          <div className="slidesSidebarEmpty">
            {model.stage === 'loading'
              ? t('slides.analyzing')
              : t('slides.noPages')}
          </div>
        ) : null}
      </div>
      <div className="slidesSidebarFooter">
        <button
          aria-expanded={insertMenuOpen}
          aria-label={t('slides.add')}
          className="slidesSidebarAdd"
          disabled={insertionKinds.length === 0 || !model.actions || model.busy}
          onClick={() => {
            setSlideMenu(null)
            setInsertMenuOpen((open) => !open)
          }}
          title={insertionKinds.length === 0 || !model.actions
            ? t('slides.addUnavailable')
            : t('slides.add')}
          type="button"
        >
          <IconPlus aria-hidden="true" size={17} stroke={1.9} />
          <span>{t('slides.add')}</span>
        </button>
        <span className="slidesSidebarCount">
          {navigation.pageCount > 0
            ? t('slides.pageCount', {
                current: navigation.currentOrdinal + 1,
                total: navigation.pageCount
              })
            : t('slides.zeroPages')}
        </span>
        {insertMenuOpen ? (
          <SlidesInsertMenu
            kinds={insertionKinds}
            menuRef={menuRef}
            onChoose={(kind) => {
              model.actions?.insert(
                kind,
                currentInspection?.logicalSlideIndex ?? null
              )
              setInsertMenuOpen(false)
            }}
          />
        ) : null}
      </div>
      {slideMenu ? (
        <SlidesContextMenu
          canDelete={Boolean(
            model.actions && !model.busy &&
            inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.range
          )}
          canDuplicate={Boolean(
            model.actions && !model.busy &&
            inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.range
          )}
          canInsert={Boolean(model.actions && !model.busy && insertionKinds.length > 0)}
          canMoveEarlier={Boolean(
            model.actions && !model.busy && slideMenu.logicalSlideIndex > 0 &&
            inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.range &&
            inspection.logicalSlides[slideMenu.logicalSlideIndex - 1]?.range
          )}
          canMoveLater={Boolean(
            model.actions && !model.busy &&
            inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.range &&
            inspection.logicalSlides[slideMenu.logicalSlideIndex + 1]?.range
          )}
          menuRef={menuRef}
          state={slideMenu}
          onClose={() => setSlideMenu(null)}
          onDuplicate={() => model.actions?.duplicate(slideMenu.logicalSlideIndex)}
          onDelete={() => model.actions?.delete(slideMenu.logicalSlideIndex)}
          onInsert={() => {
            setSlideMenu(null)
            setInsertMenuOpen(true)
          }}
          onMoveEarlier={() => model.actions?.move(
            slideMenu.logicalSlideIndex,
            slideMenu.logicalSlideIndex - 1,
            'before'
          )}
          onMoveLater={() => model.actions?.move(
            slideMenu.logicalSlideIndex,
            slideMenu.logicalSlideIndex + 1,
            'after'
          )}
        />
      ) : null}
    </section>
  )
}

function SlideThumbnail({
  active,
  dragging,
  dropPosition,
  movable,
  logicalSlideIndex,
  ordinal,
  overlayIndex,
  overlayCount,
  page,
  title,
  onActivate,
  onContextMenu,
  onDragEnd,
  onDragLeave,
  onDragOver,
  onDragStart,
  onDrop
}: {
  active: boolean
  dragging: boolean
  dropPosition: 'before' | 'after' | null
  movable: boolean
  logicalSlideIndex?: number
  ordinal: number
  overlayIndex: number
  overlayCount: number
  page: SlidesWorkspaceModel['navigation']['pages'][number]
  title?: string
  onActivate: () => void
  onContextMenu: (event: MouseEvent<HTMLButtonElement>) => void
  onDragEnd: (event: DragEvent<HTMLButtonElement>) => void
  onDragLeave: (event: DragEvent<HTMLButtonElement>) => void
  onDragOver: (event: DragEvent<HTMLButtonElement>) => void
  onDragStart: (event: DragEvent<HTMLButtonElement>) => void
  onDrop: (event: DragEvent<HTMLButtonElement>) => void
}): JSX.Element {
  const { t } = useI18n()
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const [nearViewport, setNearViewport] = useState(
    () => typeof IntersectionObserver === 'undefined'
  )
  const thumbnailUrl = useSvgThumbnailUrl(page.svg, nearViewport || active)

  useEffect(() => {
    const element = buttonRef.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => setNearViewport(entries.some((entry) => entry.isIntersecting)),
      { rootMargin: '240px 0px' }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (active) buttonRef.current?.scrollIntoView({ block: 'nearest' })
  }, [active])

  return (
    <button
      aria-current={active ? 'page' : undefined}
      aria-label={title
        ? t('slides.thumbnailWithTitle', { number: ordinal + 1, title })
        : t('slides.thumbnail', { number: ordinal + 1 })}
      className="slidesSidebarThumbnail"
      data-active={active ? 'true' : 'false'}
      data-dragging={dragging ? 'true' : 'false'}
      data-drop-position={dropPosition ?? undefined}
      data-movable={movable ? 'true' : 'false'}
      data-logical-slide-index={logicalSlideIndex}
      data-page-index={page.pageIndex}
      draggable={movable}
      onClick={onActivate}
      onContextMenu={onContextMenu}
      onDragEnd={onDragEnd}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDragStart={onDragStart}
      onDrop={onDrop}
      ref={buttonRef}
      role="option"
      type="button"
    >
      <span className="slidesSidebarOrdinal">{ordinal + 1}</span>
      <span
        className="slidesSidebarPageFrame"
        style={{ aspectRatio: `${page.pageSize.width} / ${page.pageSize.height}` }}
      >
        {thumbnailUrl ? <img alt="" draggable={false} src={thumbnailUrl} /> : null}
        {overlayCount > 1 ? (
          <span className="slidesSidebarOverlayBadge">
            {overlayIndex + 1}/{overlayCount}
          </span>
        ) : null}
      </span>
      <span className="slidesSidebarThumbnailTitle">
        {title || t('slides.untitled', { number: ordinal + 1 })}
      </span>
    </button>
  )
}

function slideDropPosition(
  event: DragEvent<HTMLButtonElement>
): 'before' | 'after' {
  const bounds = event.currentTarget.getBoundingClientRect()
  return event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after'
}

function useSvgThumbnailUrl(svg: string, active: boolean): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!active || !svg) {
      setUrl(null)
      return
    }
    if (typeof URL.createObjectURL !== 'function') {
      setUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)
      return
    }
    const nextUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    setUrl(nextUrl)
    return () => URL.revokeObjectURL(nextUrl)
  }, [active, svg])
  return url
}

function SlidesInsertMenu({
  kinds,
  menuRef,
  onChoose
}: {
  kinds: SlideInsertionKind[]
  menuRef: RefObject<HTMLDivElement | null>
  onChoose: (kind: SlideInsertionKind) => void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div className="slidesSidebarMenu slidesSidebarInsertMenu" ref={menuRef} role="menu">
      {kinds.map((kind) => {
        const Icon = kind === 'section'
          ? IconSection
          : kind === 'heading'
            ? IconHeading
            : IconFilePlus
        return (
          <button key={kind} onClick={() => onChoose(kind)} role="menuitem" type="button">
            <Icon aria-hidden="true" size={16} stroke={1.8} />
            <span>{t(slideInsertionLabelKey(kind))}</span>
          </button>
        )
      })}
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

function SlidesContextMenu({
  canDelete,
  canDuplicate,
  canInsert,
  canMoveEarlier,
  canMoveLater,
  menuRef,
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
  state: SlideMenuState
  onClose: () => void
  onDuplicate: () => void
  onDelete: () => void
  onInsert: () => void
  onMoveEarlier: () => void
  onMoveLater: () => void
}): JSX.Element {
  const { t } = useI18n()
  const style = useMemo(() => ({ left: state.x, top: state.y }), [state.x, state.y])
  return (
    <div className="slidesSidebarMenu slidesSidebarContextMenu" ref={menuRef} role="menu" style={style}>
      <button
        data-action="insert"
        disabled={!canInsert}
        onClick={() => { onInsert(); onClose() }}
        role="menuitem"
        type="button"
      >
        <IconFilePlus aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.new')}</span>
      </button>
      <button
        data-action="duplicate"
        disabled={!canDuplicate}
        onClick={() => { onDuplicate(); onClose() }}
        role="menuitem"
        type="button"
      >
        <IconCopy aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.duplicate')}</span>
      </button>
      <span className="slidesSidebarMenuSeparator" />
      <button
        data-action="move-earlier"
        disabled={!canMoveEarlier}
        onClick={() => { onMoveEarlier(); onClose() }}
        role="menuitem"
        type="button"
      >
        <IconArrowUp aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.moveEarlier')}</span>
      </button>
      <button
        data-action="move-later"
        disabled={!canMoveLater}
        onClick={() => { onMoveLater(); onClose() }}
        role="menuitem"
        type="button"
      >
        <IconArrowDown aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.moveLater')}</span>
      </button>
      <span className="slidesSidebarMenuSeparator" />
      <button
        className="isDestructive"
        data-action="delete"
        disabled={!canDelete}
        onClick={() => { onDelete(); onClose() }}
        role="menuitem"
        type="button"
      >
        <IconTrash aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.delete')}</span>
      </button>
    </div>
  )
}
