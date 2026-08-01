import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type JSX,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent
} from 'react'
import IconNotes from '@tabler/icons-react/dist/esm/icons/IconNotes.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconSection from '@tabler/icons-react/dist/esm/icons/IconSection.mjs'

import { useI18n } from '../app/locale'
import {
  SlidesContextMenu,
  SlidesInsertMenu,
  type SlideContextMenuState
} from './slides-menus'
import type { SlidesWorkspaceModel } from './slides-workspace'

export type SlidesSidebarModel = SlidesWorkspaceModel

interface SlideDropState {
  logicalSlideIndex: number
  position: 'before' | 'after'
}

export function SlidesSidebar({ model }: { model: SlidesSidebarModel }): JSX.Element {
  const { t } = useI18n()
  const { navigation, inspection } = model
  const [insertMenuOpen, setInsertMenuOpen] = useState(false)
  const [insertAfterLogicalSlideIndex, setInsertAfterLogicalSlideIndex] = useState<number | null>(null)
  const [slideMenu, setSlideMenu] = useState<SlideContextMenuState | null>(null)
  const [draggingLogicalSlide, setDraggingLogicalSlide] = useState<number | null>(null)
  const [dropTarget, setDropTarget] = useState<SlideDropState | null>(null)
  const draggingLogicalSlideRef = useRef<number | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const addButtonRef = useRef<HTMLButtonElement | null>(null)
  const sidebarRef = useRef<HTMLElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const contextTriggerRef = useRef<HTMLElement | null>(null)
  const pendingDeleteFocusOrdinalRef = useRef<number | null>(null)
  const thumbnailRefs = useRef(new Map<number, HTMLButtonElement>())
  const [nearViewportPages, setNearViewportPages] = useState<ReadonlySet<number>>(
    () => new Set()
  )
  const pageKey = navigation.pages.map((page) => page.pageIndex).join(':')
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
    const closeOnBlur = (): void => {
      setInsertMenuOpen(false)
      setSlideMenu(null)
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('blur', closeOnBlur)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('blur', closeOnBlur)
    }
  }, [insertMenuOpen, slideMenu])

  useEffect(() => {
    if (model.busy) return
    const pendingOrdinal = pendingDeleteFocusOrdinalRef.current
    const focusStayedInSidebar = sidebarRef.current?.contains(document.activeElement) === true
    if (pendingOrdinal === null && !focusStayedInSidebar) return
    const targetOrdinal = pendingOrdinal === null
      ? navigation.currentOrdinal
      : Math.min(pendingOrdinal, navigation.pageCount - 1)
    const target = navigation.pages[Math.max(0, targetOrdinal)]
    if (target) {
      thumbnailRefs.current.get(target.pageIndex)?.focus({ preventScroll: true })
    } else {
      addButtonRef.current?.focus({ preventScroll: true })
    }
    pendingDeleteFocusOrdinalRef.current = null
  }, [model.busy, navigation.currentOrdinal, navigation.pageCount, pageKey])

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      setNearViewportPages((current) => {
        let next: Set<number> | null = null
        for (const entry of entries) {
          const pageIndex = Number((entry.target as HTMLElement).dataset.pageIndex)
          if (!Number.isInteger(pageIndex) || current.has(pageIndex) === entry.isIntersecting) {
            continue
          }
          next ??= new Set(current)
          if (entry.isIntersecting) next.add(pageIndex)
          else next.delete(pageIndex)
        }
        return next ?? current
      })
    }, { root: listRef.current, rootMargin: '240px 0px' })
    for (const thumbnail of thumbnailRefs.current.values()) observer.observe(thumbnail)
    return () => observer.disconnect()
  }, [pageKey])

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!(event.target instanceof HTMLButtonElement)) return
    const pageIndex = Number(event.target.dataset.pageIndex)
    const ordinal = navigation.pages.findIndex((page) => page.pageIndex === pageIndex)
    if (ordinal < 0) return
    const pageInspection = inspection?.pages.find((page) => page.pageIndex === pageIndex)
    const logicalSlideIndex = pageInspection?.logicalSlideIndex
    const hasOwnedLogicalSlide = logicalSlideIndex !== undefined && Boolean(
      inspection?.logicalSlides[logicalSlideIndex]?.range
    )
    if (
      pageInspection &&
      (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
    ) {
      event.preventDefault()
      const bounds = event.target.getBoundingClientRect()
      contextTriggerRef.current = event.target
      setInsertMenuOpen(false)
      setSlideMenu({
        x: bounds.left + Math.min(32, bounds.width / 2),
        y: bounds.bottom,
        label: pageInspection.title
          ? t('slides.thumbnailWithTitle', {
              number: ordinal + 1,
              title: pageInspection.title
            })
          : t('slides.thumbnail', { number: ordinal + 1 }),
        logicalSlideIndex: pageInspection.logicalSlideIndex,
        pageOrdinal: ordinal
      })
      return
    }
    if (
      (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey &&
      event.key.toLowerCase() === 'd' && hasOwnedLogicalSlide && model.actions && !model.busy
    ) {
      event.preventDefault()
      model.actions.duplicate(logicalSlideIndex)
      return
    }
    if (
      (event.key === 'Backspace' || event.key === 'Delete') &&
      hasOwnedLogicalSlide && model.actions && !model.busy
    ) {
      event.preventDefault()
      pendingDeleteFocusOrdinalRef.current = ordinal
      model.actions.delete(logicalSlideIndex)
      return
    }
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      const direction = event.key === 'ArrowUp' ? -1 : 1
      const targetLogicalSlideIndex = logicalSlideIndex === undefined
        ? -1
        : logicalSlideIndex + direction
      const movable = logicalSlideIndex !== undefined && targetLogicalSlideIndex >= 0 &&
        Boolean(inspection?.logicalSlides[logicalSlideIndex]?.range) &&
        Boolean(inspection?.logicalSlides[targetLogicalSlideIndex]?.range)
      if (!movable || !model.actions || model.busy) return
      event.preventDefault()
      model.actions.move(
        logicalSlideIndex,
        targetLogicalSlideIndex,
        direction < 0 ? 'before' : 'after'
      )
      return
    }
    let nextOrdinal: number | null = null
    if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') nextOrdinal = ordinal - 1
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') nextOrdinal = ordinal + 1
    if (event.key === 'Home') nextOrdinal = 0
    if (event.key === 'End') nextOrdinal = navigation.pageCount - 1
    if (nextOrdinal === null) return
    event.preventDefault()
    navigation.jumpToOrdinal(nextOrdinal)
    const nextPage = navigation.pages[Math.max(0, Math.min(nextOrdinal, navigation.pageCount - 1))]
    if (nextPage) thumbnailRefs.current.get(nextPage.pageIndex)?.focus()
  }

  return (
    <section className="slidesSidebar" data-testid="slides-sidebar" ref={sidebarRef}>
      <div
        aria-label={t('slides.outline')}
        aria-busy={model.busy || model.stage === 'loading'}
        className="slidesSidebarList"
        onKeyDown={handleListKeyDown}
        ref={listRef}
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
          const startsSection = pageInspection?.overlayIndex === 0 &&
            logicalSlide?.outlineKind === 'section'
          return (
            <Fragment key={page.pageIndex}>
              {startsSection ? (
                <div aria-hidden="true" className="slidesSidebarSectionLabel">
                  <IconSection size={13} stroke={1.8} />
                  <span>{logicalSlide.title ?? t('slides.sectionUntitled')}</span>
                </div>
              ) : null}
              <SlideThumbnail
                active={ordinal === navigation.currentOrdinal}
                dragging={draggingLogicalSlide === pageInspection?.logicalSlideIndex}
                dropPosition={dropPosition}
                hasSpeakerNote={pageInspection?.speakerNote !== undefined}
                logicalSlideIndex={pageInspection?.logicalSlideIndex}
                movable={movable}
                ordinal={ordinal}
                outlineKind={logicalSlide?.outlineKind ?? 'slide'}
                overlayIndex={pageInspection?.overlayIndex ?? 0}
                overlayCount={overlayCount}
                page={page}
                nearViewport={
                  typeof IntersectionObserver === 'undefined' ||
                  nearViewportPages.has(page.pageIndex)
                }
                total={navigation.pageCount}
                title={pageInspection?.title}
                onElement={(element) => {
                  if (element) thumbnailRefs.current.set(page.pageIndex, element)
                  else thumbnailRefs.current.delete(page.pageIndex)
                }}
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
                  contextTriggerRef.current = event.currentTarget
                  setInsertMenuOpen(false)
                  setSlideMenu({
                    x: event.clientX,
                    y: event.clientY,
                    label: pageInspection.title
                      ? t('slides.thumbnailWithTitle', {
                          number: ordinal + 1,
                          title: pageInspection.title
                        })
                      : t('slides.thumbnail', { number: ordinal + 1 }),
                    logicalSlideIndex: pageInspection.logicalSlideIndex,
                    pageOrdinal: ordinal
                  })
                }}
              />
            </Fragment>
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
      {model.issue ? (
        <div className="slidesSidebarStatus isError" role="alert" title={model.issue}>
          {model.issue}
        </div>
      ) : model.busy ? (
        <div aria-live="polite" className="slidesSidebarStatus" role="status">
          <span aria-hidden="true" className="slidesSidebarMenuSpinner" />
          {t('slides.updating')}
        </div>
      ) : null}
      <div className="slidesSidebarFooter">
        <button
          aria-expanded={insertMenuOpen}
          aria-label={t('slides.add')}
          className="slidesSidebarAdd"
          disabled={insertionKinds.length === 0 || !model.actions || model.busy}
          onClick={() => {
            setSlideMenu(null)
            setInsertMenuOpen((open) => {
              if (open) return false
              const afterLogicalSlideIndex = currentInspection?.logicalSlideIndex ?? null
              setInsertAfterLogicalSlideIndex(afterLogicalSlideIndex)
              model.actions?.discoverConstructors(afterLogicalSlideIndex)
              return true
            })
          }}
          ref={addButtonRef}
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
            constructors={model.constructors.items}
            constructorStage={model.constructors.stage}
            kinds={insertionKinds}
            menuRef={menuRef}
            restoreFocusTo={addButtonRef}
            onClose={() => setInsertMenuOpen(false)}
            onChoose={(kind) => {
              model.actions?.insert(kind, insertAfterLogicalSlideIndex)
            }}
            onChooseConstructor={(constructor) => {
              model.actions?.insertConstructor(
                constructor,
                insertAfterLogicalSlideIndex
              )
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
          restoreFocusTo={contextTriggerRef}
          state={slideMenu}
          onClose={() => setSlideMenu(null)}
          onDuplicate={() => model.actions?.duplicate(slideMenu.logicalSlideIndex)}
          onDelete={() => {
            pendingDeleteFocusOrdinalRef.current = slideMenu.pageOrdinal
            model.actions?.delete(slideMenu.logicalSlideIndex)
          }}
          onInsert={() => {
            const afterLogicalSlideIndex = slideMenu.logicalSlideIndex
            setSlideMenu(null)
            setInsertAfterLogicalSlideIndex(afterLogicalSlideIndex)
            setInsertMenuOpen(true)
            model.actions?.discoverConstructors(afterLogicalSlideIndex)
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
  hasSpeakerNote,
  movable,
  logicalSlideIndex,
  nearViewport,
  ordinal,
  outlineKind,
  overlayIndex,
  overlayCount,
  page,
  total,
  title,
  onElement,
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
  hasSpeakerNote: boolean
  movable: boolean
  logicalSlideIndex?: number
  nearViewport: boolean
  ordinal: number
  outlineKind: 'section' | 'slide'
  overlayIndex: number
  overlayCount: number
  page: SlidesWorkspaceModel['navigation']['pages'][number]
  total: number
  title?: string
  onElement: (element: HTMLButtonElement | null) => void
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
  const thumbnailUrl = useSvgThumbnailUrl(page.svg, nearViewport || active)

  useEffect(() => {
    if (active) buttonRef.current?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const label = outlineKind === 'section'
    ? title
      ? t('slides.sectionThumbnailWithTitle', { number: ordinal + 1, title })
      : t('slides.sectionThumbnail', { number: ordinal + 1 })
    : title
      ? t('slides.thumbnailWithTitle', { number: ordinal + 1, title })
      : t('slides.thumbnail', { number: ordinal + 1 })

  return (
    <button
      aria-current={active ? 'page' : undefined}
      aria-haspopup="menu"
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Shift+F10 Control+D Meta+D Delete Backspace"
      aria-label={hasSpeakerNote ? `${label}, ${t('slides.notes.available')}` : label}
      className="slidesSidebarThumbnail"
      aria-posinset={ordinal + 1}
      aria-selected={active}
      aria-setsize={total}
      data-active={active ? 'true' : 'false'}
      data-dragging={dragging ? 'true' : 'false'}
      data-drop-position={dropPosition ?? undefined}
      data-movable={movable ? 'true' : 'false'}
      data-outline-kind={outlineKind}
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
      ref={(element) => {
        buttonRef.current = element
        onElement(element)
      }}
      role="option"
      tabIndex={active ? 0 : -1}
      type="button"
    >
      <span className="slidesSidebarOrdinal">{ordinal + 1}</span>
      <span
        className="slidesSidebarPageFrame"
        style={{ aspectRatio: `${page.pageSize.width} / ${page.pageSize.height}` }}
      >
        {thumbnailUrl ? <img alt="" draggable={false} src={thumbnailUrl} /> : null}
        {hasSpeakerNote ? (
          <span
            aria-hidden="true"
            className="slidesSidebarNotesBadge"
            title={t('slides.notes.available')}
          >
            <IconNotes size={11} stroke={2} />
          </span>
        ) : null}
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
