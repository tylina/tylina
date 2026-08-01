import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject
} from 'react'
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

export function SlidesSidebar({ model }: { model: SlidesSidebarModel }): JSX.Element {
  const { t } = useI18n()
  const { navigation, inspection } = model
  const [insertMenuOpen, setInsertMenuOpen] = useState(false)
  const [slideMenu, setSlideMenu] = useState<SlideMenuState | null>(null)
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
          return (
            <SlideThumbnail
              active={ordinal === navigation.currentOrdinal}
              key={page.pageIndex}
              ordinal={ordinal}
              overlayIndex={pageInspection?.overlayIndex ?? 0}
              overlayCount={overlayCount}
              page={page}
              title={pageInspection?.title}
              onActivate={() => navigation.jumpToOrdinal(ordinal)}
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
          disabled={insertionKinds.length === 0 || !model.actions}
          onClick={() => {
            setSlideMenu(null)
            setInsertMenuOpen((open) => !open)
          }}
          title={insertionKinds.length === 0 || !model.actions ? t('slides.addUnavailable') : t('slides.add')}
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
            model.actions && inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.range
          )}
          canDuplicate={Boolean(
            model.actions && inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.range
          )}
          canInsert={Boolean(model.actions && insertionKinds.length > 0)}
          menuRef={menuRef}
          state={slideMenu}
          onClose={() => setSlideMenu(null)}
          onDuplicate={() => model.actions?.duplicate(slideMenu.logicalSlideIndex)}
          onDelete={() => model.actions?.delete(slideMenu.logicalSlideIndex)}
          onInsert={() => {
            setSlideMenu(null)
            setInsertMenuOpen(true)
          }}
        />
      ) : null}
    </section>
  )
}

function SlideThumbnail({
  active,
  ordinal,
  overlayIndex,
  overlayCount,
  page,
  title,
  onActivate,
  onContextMenu
}: {
  active: boolean
  ordinal: number
  overlayIndex: number
  overlayCount: number
  page: SlidesWorkspaceModel['navigation']['pages'][number]
  title?: string
  onActivate: () => void
  onContextMenu: (event: MouseEvent<HTMLButtonElement>) => void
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
      data-page-index={page.pageIndex}
      onClick={onActivate}
      onContextMenu={onContextMenu}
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
        const Icon = kind === 'section' ? IconSection : kind === 'heading' ? IconHeading : IconFilePlus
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
  menuRef,
  state,
  onClose,
  onDuplicate,
  onDelete,
  onInsert
}: {
  canDelete: boolean
  canDuplicate: boolean
  canInsert: boolean
  menuRef: RefObject<HTMLDivElement | null>
  state: SlideMenuState
  onClose: () => void
  onDuplicate: () => void
  onDelete: () => void
  onInsert: () => void
}): JSX.Element {
  const { t } = useI18n()
  const style = useMemo(() => ({ left: state.x, top: state.y }), [state.x, state.y])
  return (
    <div className="slidesSidebarMenu slidesSidebarContextMenu" ref={menuRef} role="menu" style={style}>
      <button disabled={!canInsert} onClick={() => { onInsert(); onClose() }} role="menuitem" type="button">
        <IconFilePlus aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.new')}</span>
      </button>
      <button disabled={!canDuplicate} onClick={() => { onDuplicate(); onClose() }} role="menuitem" type="button">
        <IconCopy aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.duplicate')}</span>
      </button>
      <span className="slidesSidebarMenuSeparator" />
      <button className="isDestructive" disabled={!canDelete} onClick={() => { onDelete(); onClose() }} role="menuitem" type="button">
        <IconTrash aria-hidden="true" size={16} stroke={1.8} />
        <span>{t('slides.context.delete')}</span>
      </button>
    </div>
  )
}
