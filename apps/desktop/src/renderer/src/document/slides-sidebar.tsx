import {
  Fragment,
  useEffect,
  useMemo,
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
import type { SlideInsertionKind, SourceRange } from '@tylina/document-intelligence'

import { useI18n } from '../app/locale'
import { writeTypstSourceToSystemClipboard } from '../clipboard/conversion'
import {
  SlidesContextMenu,
  SlidesInsertMenu,
  type SlideContextMenuState
} from './slides-menus'
import {
  createSlidesDragAutoScroller,
  type SlidesDragAutoScroller
} from './slides-drag-auto-scroll'
import { inspectSlidePageSequence } from './slides-page-semantics'
import type { SlidesWorkspaceModel } from './slides-workspace'
import { useDecodedImageSource } from './use-decoded-image-source'
import {
  createSlidesThumbnailPixelPerPt,
  type SlidesThumbnailDemand,
  type SlidesThumbnailPage
} from './use-slides-thumbnail-pages'

export type SlidesSidebarModel = SlidesWorkspaceModel

interface SlideDropState {
  logicalSlideIndex: number
  position: 'before' | 'after'
}

interface SlideInsertMenuState {
  afterLogicalSlideIndex: number | null
  anchor: { x: number; y: number }
  kinds: SlideInsertionKind[]
}

export function SlidesSidebar({
  model,
  onNavigateToSource
}: {
  model: SlidesSidebarModel
  onNavigateToSource?: (range: SourceRange) => void
}): JSX.Element {
  const { t } = useI18n()
  const { navigation, inspection } = model
  const thumbnailPages = model.thumbnails.pages
  const setThumbnailDemand = model.thumbnails.setDemand
  const [insertMenu, setInsertMenu] = useState<SlideInsertMenuState | null>(null)
  const [slideMenu, setSlideMenu] = useState<SlideContextMenuState | null>(null)
  const [draggingLogicalSlide, setDraggingLogicalSlide] = useState<number | null>(null)
  const [dropTarget, setDropTarget] = useState<SlideDropState | null>(null)
  const draggingLogicalSlideRef = useRef<number | null>(null)
  const draggingPageIndexRef = useRef<number | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const addButtonRef = useRef<HTMLButtonElement | null>(null)
  const insertMenuTriggerRef = useRef<HTMLElement | null>(null)
  const sidebarRef = useRef<HTMLElement | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const contextTriggerRef = useRef<HTMLElement | null>(null)
  const dragAutoScrollerRef = useRef<SlidesDragAutoScroller | null>(null)
  const pendingDeleteFocusOrdinalRef = useRef<number | null>(null)
  const manualFilmstripScrollUntilRef = useRef(0)
  const revealingActiveThumbnailRef = useRef(false)
  const thumbnailRefs = useRef(new Map<number, HTMLButtonElement>())
  const [nearViewportPages, setNearViewportPages] = useState<ReadonlySet<number>>(
    () => new Set()
  )
  const [thumbnailLayoutEpoch, setThumbnailLayoutEpoch] = useState(0)
  const pageKey = useMemo(
    () => navigation.pages.map((page) => page.pageIndex).join(':'),
    [navigation.pages]
  )
  const pageInspectionByIndex = useMemo(
    () => new Map(inspection?.pages.map((page) => [page.pageIndex, page]) ?? []),
    [inspection]
  )
  const pageByIndex = useMemo(
    () => new Map(navigation.pages.map((page) => [page.pageIndex, page])),
    [navigation.pages]
  )
  const insertionKinds = inspection?.insertions ?? []
  const lastLogicalSlideIndex = inspection?.logicalSlides[
    inspection.logicalSlides.length - 1
  ]?.logicalSlideIndex ?? null
  const activeConstructorDiscovery = insertMenu &&
    model.constructors.afterLogicalSlideIndex === insertMenu.afterLogicalSlideIndex
    ? model.constructors
    : null
  const insertMenuConstructorStage = activeConstructorDiscovery &&
    (activeConstructorDiscovery.stage === 'ready' ||
      activeConstructorDiscovery.stage === 'error')
    ? activeConstructorDiscovery.stage
    : 'loading'
  useEffect(() => {
    const scroller = createSlidesDragAutoScroller({
      getContainer: () => listRef.current
    })
    dragAutoScrollerRef.current = scroller
    return () => {
      scroller.stop()
      dragAutoScrollerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!insertMenu && !slideMenu) return
    const close = (event: PointerEvent): void => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return
      setInsertMenu(null)
      setSlideMenu(null)
    }
    const closeOnBlur = (): void => {
      setInsertMenu(null)
      setSlideMenu(null)
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('blur', closeOnBlur)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('blur', closeOnBlur)
    }
  }, [insertMenu, slideMenu])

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
    if (performance.now() < manualFilmstripScrollUntilRef.current) return
    const page = navigation.currentPage
    const thumbnail = page ? thumbnailRefs.current.get(page.pageIndex) : null
    if (!thumbnail) return
    revealingActiveThumbnailRef.current = true
    thumbnail.scrollIntoView({ block: 'nearest' })
    const reset = window.requestAnimationFrame(() => {
      revealingActiveThumbnailRef.current = false
    })
    return () => window.cancelAnimationFrame(reset)
  }, [navigation.currentPage?.pageIndex, pageKey])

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

  useEffect(() => {
    const update = (): void => setThumbnailLayoutEpoch((current) => current + 1)
    const list = listRef.current
    const observer = typeof ResizeObserver === 'undefined' || !list
      ? null
      : new ResizeObserver(update)
    if (list) observer?.observe(list)
    window.addEventListener('resize', update)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])

  useEffect(() => {
    const demands: SlidesThumbnailDemand[] = []
    const demandedPageIndices = [
      ...(navigation.currentPage ? [navigation.currentPage.pageIndex] : []),
      ...nearViewportPages
    ]
    for (const pageIndex of demandedPageIndices) {
      const page = pageByIndex.get(pageIndex)
      if (!page) continue
      const frame = thumbnailRefs.current.get(pageIndex)?.querySelector<HTMLElement>(
        '.slidesSidebarPageFrame'
      )
      demands.push({
        pageIndex,
        pixelPerPt: createSlidesThumbnailPixelPerPt({
          devicePixelRatio: window.devicePixelRatio || 1,
          displayWidth: frame?.getBoundingClientRect().width ?? 0,
          pageWidth: page.pageSize.width
        })
      })
    }
    setThumbnailDemand(demands)
  }, [
    navigation.currentPage?.pageIndex,
    nearViewportPages,
    pageByIndex,
    setThumbnailDemand,
    thumbnailLayoutEpoch
  ])

  const activateOrdinal = (ordinal: number): void => {
    if (navigation.pageCount === 0) return
    const nextOrdinal = Math.max(0, Math.min(ordinal, navigation.pageCount - 1))
    const page = navigation.pages[nextOrdinal]
    navigation.jumpToOrdinal(nextOrdinal)
    if (!navigation.enabled || !page || !onNavigateToSource) return
    const pageInspection = pageInspectionByIndex.get(page.pageIndex)
    const entryCaret = pageInspection
      ? inspection?.logicalSlides[pageInspection.logicalSlideIndex]?.entryCaret
      : undefined
    if (!entryCaret) return
    model.focusSourceEntry?.(page.pageIndex, entryCaret)
    onNavigateToSource(entryCaret)
  }

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!(event.target instanceof HTMLButtonElement)) return
    const pageIndex = Number(event.target.dataset.pageIndex)
    const ordinal = navigation.pages.findIndex((page) => page.pageIndex === pageIndex)
    if (ordinal < 0) return
    const pageInspection = inspection?.pages.find((page) => page.pageIndex === pageIndex)
    const logicalSlideIndex = pageInspection?.logicalSlideIndex
    const logicalSlide = logicalSlideIndex === undefined
      ? undefined
      : inspection?.logicalSlides[logicalSlideIndex]
    const hasOwnedLogicalSlide = logicalSlideIndex !== undefined && Boolean(
      logicalSlide?.range
    )
    const canCopyLogicalSlide = hasOwnedLogicalSlide && model.stage === 'ready' &&
      Boolean(model.actions) && !model.busy
    if (
      pageInspection &&
      (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
    ) {
      event.preventDefault()
      const bounds = event.target.getBoundingClientRect()
      contextTriggerRef.current = event.target
      setInsertMenu(null)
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
      event.key.toLowerCase() === 'd' && canCopyLogicalSlide &&
      logicalSlide?.canDuplicate
    ) {
      event.preventDefault()
      model.actions?.duplicate(logicalSlideIndex, pageIndex)
      return
    }
    if (
      (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey &&
      (event.key.toLowerCase() === 'c' || event.key.toLowerCase() === 'x') &&
      canCopyLogicalSlide &&
      (event.key.toLowerCase() !== 'x' || logicalSlide?.canDelete)
    ) {
      event.preventDefault()
      const copied = model.actions?.copySource(logicalSlideIndex)
      if (copied && writeTypstSourceToSystemClipboard(copied) &&
        event.key.toLowerCase() === 'x') {
        pendingDeleteFocusOrdinalRef.current = ordinal
        model.actions?.delete(logicalSlideIndex)
      }
      return
    }
    if (
      (event.key === 'Backspace' || event.key === 'Delete') &&
      canCopyLogicalSlide && logicalSlide?.canDelete
    ) {
      event.preventDefault()
      pendingDeleteFocusOrdinalRef.current = ordinal
      model.actions?.delete(logicalSlideIndex)
      return
    }
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      const direction = event.key === 'ArrowUp' ? -1 : 1
      const targetLogicalSlideIndex = logicalSlideIndex === undefined
        ? -1
        : logicalSlideIndex + direction
      const movable = logicalSlideIndex !== undefined && targetLogicalSlideIndex >= 0 &&
        (direction < 0
          ? logicalSlide?.canMoveEarlier === true
          : logicalSlide?.canMoveLater === true)
      if (!movable || !model.actions || model.busy) return
      if (logicalSlideIndex === undefined) return
      event.preventDefault()
      model.actions.move(
        logicalSlideIndex,
        targetLogicalSlideIndex,
        direction < 0 ? 'before' : 'after',
        pageIndex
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
    activateOrdinal(nextOrdinal)
    const nextPage = navigation.pages[Math.max(0, Math.min(nextOrdinal, navigation.pageCount - 1))]
    if (nextPage) thumbnailRefs.current.get(nextPage.pageIndex)?.focus()
  }

  return (
    <section
      className="slidesSidebar"
      data-constructor-stage={model.constructors.stage}
      data-thumbnail-error={model.thumbnails.lastError ?? undefined}
      data-thumbnail-ready={thumbnailPages.size > 0 ? 'true' : 'false'}
      data-thumbnail-renderer-attached={
        model.thumbnails.rendererAttached ? 'true' : 'false'
      }
      data-testid="slides-sidebar"
      ref={sidebarRef}
    >
      <div
        aria-label={t('slides.outline')}
        aria-busy={model.busy || model.stage === 'loading'}
        className="slidesSidebarList"
        onDragEnd={() => dragAutoScrollerRef.current?.stop()}
        onDragLeave={(event) => {
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          ) return
          dragAutoScrollerRef.current?.stop()
        }}
        onDragOver={(event) => {
          if (draggingLogicalSlideRef.current !== null) {
            dragAutoScrollerRef.current?.updatePointer(event.clientY)
          }
        }}
        onDrop={() => dragAutoScrollerRef.current?.stop()}
        onKeyDown={handleListKeyDown}
        onScroll={() => {
          if (revealingActiveThumbnailRef.current) return
          manualFilmstripScrollUntilRef.current = performance.now() + 1_000
        }}
        onWheel={() => {
          if (!insertMenu && !slideMenu) return
          setInsertMenu(null)
          setSlideMenu(null)
        }}
        ref={listRef}
        role="listbox"
      >
        {navigation.pages.map((page, ordinal) => {
          const pageInspection = pageInspectionByIndex.get(page.pageIndex)
          const logicalSlide = pageInspection
            ? inspection?.logicalSlides[pageInspection.logicalSlideIndex]
            : undefined
          const sequence = inspectSlidePageSequence(inspection, page.pageIndex)
          const movable = Boolean(
            model.actions && !model.busy &&
            (logicalSlide?.canMoveEarlier || logicalSlide?.canMoveLater)
          )
          const dropPosition = dropTarget && dropTarget.logicalSlideIndex ===
            pageInspection?.logicalSlideIndex
            ? dropTarget.position
            : null
          const startsSection = page.pageIndex === logicalSlide?.firstPageIndex &&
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
                overflowCount={sequence.overflowCount}
                overflowIndex={sequence.overflowIndex}
                overlayIndex={sequence.subslideIndex}
                overlayCount={sequence.subslideCount}
                page={page}
                thumbnail={thumbnailPages.get(page.pageIndex)}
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
                onActivate={() => activateOrdinal(ordinal)}
                onDragEnd={() => {
                  dragAutoScrollerRef.current?.stop()
                  draggingLogicalSlideRef.current = null
                  draggingPageIndexRef.current = null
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
                  draggingPageIndexRef.current = page.pageIndex
                  navigation.jumpToOrdinal(ordinal)
                  setDraggingLogicalSlide(source)
                  setDropTarget(null)
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', `tylina-slide:${source}`)
                }}
                onDrop={(event) => {
                  const from = draggingLogicalSlideRef.current
                  const focusPageIndex = draggingPageIndexRef.current
                  const target = pageInspection?.logicalSlideIndex
                  if (from === null || target === undefined || from === target || !movable) return
                  event.preventDefault()
                  dragAutoScrollerRef.current?.stop()
                  model.actions?.move(
                    from,
                    target,
                    slideDropPosition(event),
                    focusPageIndex ?? undefined
                  )
                  draggingLogicalSlideRef.current = null
                  draggingPageIndexRef.current = null
                  setDraggingLogicalSlide(null)
                  setDropTarget(null)
                }}
                onContextMenu={(event) => {
                  if (!pageInspection) return
                  event.preventDefault()
                  navigation.jumpToOrdinal(ordinal)
                  contextTriggerRef.current = event.currentTarget
                  setInsertMenu(null)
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
        <div className="slidesSidebarAddSlot">
          <button
            aria-expanded={Boolean(insertMenu)}
            aria-label={t('slides.add')}
            className="slidesSidebarAdd"
            disabled={insertionKinds.length === 0 || !model.actions || model.busy}
            onClick={(event) => {
              const trigger = event.currentTarget
              const bounds = trigger.getBoundingClientRect()
              setSlideMenu(null)
              setInsertMenu((open) => {
                if (open) return null
                insertMenuTriggerRef.current = trigger
                model.actions?.discoverConstructors(lastLogicalSlideIndex)
                return {
                  afterLogicalSlideIndex: lastLogicalSlideIndex,
                  anchor: { x: bounds.right + 4, y: bounds.top },
                  kinds: [...insertionKinds]
                }
              })
            }}
            ref={addButtonRef}
            title={insertionKinds.length === 0 || !model.actions
              ? t('slides.addUnavailable')
              : t('slides.add')}
            type="button"
          >
            <IconPlus aria-hidden="true" size={18} stroke={1.9} />
          </button>
        </div>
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
      {insertMenu ? (
        <SlidesInsertMenu
          anchor={insertMenu.anchor}
          constructors={activeConstructorDiscovery?.items ?? []}
          constructorStage={insertMenuConstructorStage}
          kinds={insertMenu.kinds}
          menuRef={menuRef}
          restoreFocusTo={insertMenuTriggerRef}
          visibleBoundaryRef={listRef}
          onClose={() => setInsertMenu(null)}
          onChoose={(kind) => {
            model.actions?.insert(kind, insertMenu.afterLogicalSlideIndex)
          }}
          onChooseConstructor={(constructor) => {
            model.actions?.insertConstructor(
              constructor,
              insertMenu.afterLogicalSlideIndex
            )
          }}
        />
      ) : null}
      {slideMenu ? (
        <SlidesContextMenu
          canAddSubslide={Boolean(
            model.actions && model.stage === 'ready' && !model.busy &&
            inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.canAddSubslide
          )}
          canCopy={Boolean(
            model.actions && model.stage === 'ready' && !model.busy &&
            inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.range
          )}
          canCut={Boolean(
            model.actions && model.stage === 'ready' && !model.busy &&
            inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.canDelete
          )}
          canDelete={Boolean(
            model.actions && model.stage === 'ready' && !model.busy &&
            inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.canDelete
          )}
          canDuplicate={Boolean(
            model.actions && model.stage === 'ready' && !model.busy &&
            inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.canDuplicate
          )}
          canInsert={Boolean(
            model.actions && model.stage === 'ready' && !model.busy &&
            insertionKinds.length > 0
          )}
          canMoveEarlier={Boolean(
            model.actions && model.stage === 'ready' && !model.busy &&
            inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.canMoveEarlier
          )}
          canMoveLater={Boolean(
            model.actions && model.stage === 'ready' && !model.busy &&
            inspection?.logicalSlides[slideMenu.logicalSlideIndex]?.canMoveLater
          )}
          canPaste={false}
          canSelectAll={false}
          menuRef={menuRef}
          restoreFocusTo={contextTriggerRef}
          state={slideMenu}
          visibleBoundaryRef={listRef}
          onClose={() => setSlideMenu(null)}
          onAddSubslide={() => model.actions?.addSubslide(slideMenu.logicalSlideIndex)}
          onCopy={() => {
            const source = model.actions?.copySource(slideMenu.logicalSlideIndex)
            if (source) writeTypstSourceToSystemClipboard(source)
          }}
          onCut={() => {
            const source = model.actions?.copySource(slideMenu.logicalSlideIndex)
            if (!source || !writeTypstSourceToSystemClipboard(source)) return
            pendingDeleteFocusOrdinalRef.current = slideMenu.pageOrdinal
            model.actions?.delete(slideMenu.logicalSlideIndex)
          }}
          onDuplicate={() => model.actions?.duplicate(
            slideMenu.logicalSlideIndex,
            navigation.pages[slideMenu.pageOrdinal]?.pageIndex
          )}
          onDelete={() => {
            pendingDeleteFocusOrdinalRef.current = slideMenu.pageOrdinal
            model.actions?.delete(slideMenu.logicalSlideIndex)
          }}
          onInsert={(anchor) => {
            const afterLogicalSlideIndex = slideMenu.logicalSlideIndex
            insertMenuTriggerRef.current = contextTriggerRef.current
            setSlideMenu(null)
            setInsertMenu({
              afterLogicalSlideIndex,
              anchor,
              kinds: [...insertionKinds]
            })
            model.actions?.discoverConstructors(afterLogicalSlideIndex)
          }}
          onMoveEarlier={() => model.actions?.move(
            slideMenu.logicalSlideIndex,
            slideMenu.logicalSlideIndex - 1,
            'before',
            navigation.pages[slideMenu.pageOrdinal]?.pageIndex
          )}
          onMoveLater={() => model.actions?.move(
            slideMenu.logicalSlideIndex,
            slideMenu.logicalSlideIndex + 1,
            'after',
            navigation.pages[slideMenu.pageOrdinal]?.pageIndex
          )}
          onPaste={() => undefined}
          onSelectAll={() => undefined}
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
  overflowCount,
  overflowIndex,
  overlayIndex,
  overlayCount,
  page,
  thumbnail,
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
  overflowCount: number
  overflowIndex: number
  overlayIndex: number
  overlayCount: number
  page: SlidesWorkspaceModel['navigation']['pages'][number]
  thumbnail?: SlidesThumbnailPage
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
  const thumbnailSource = useDecodedImageSource(
    (nearViewport || active) && thumbnail
      ? thumbnail.png
      : null
  )

  const label = outlineKind === 'section'
    ? title
      ? t('slides.sectionThumbnailWithTitle', { number: ordinal + 1, title })
      : t('slides.sectionThumbnail', { number: ordinal + 1 })
    : title
      ? t('slides.thumbnailWithTitle', { number: ordinal + 1, title })
      : t('slides.thumbnail', { number: ordinal + 1 })
  const semanticLabels = [
    ...(overlayCount > 1
      ? [t('slides.subslidePosition', {
          current: overlayIndex + 1,
          total: overlayCount
        })]
      : []),
    ...(overflowCount > 1
      ? [t('slides.overflowPosition', {
          current: overflowIndex + 1,
          total: overflowCount
        })]
      : []),
    ...(hasSpeakerNote ? [t('slides.notes.available')] : [])
  ]
  const accessibleLabel = semanticLabels.length > 0
    ? `${label}, ${semanticLabels.join(', ')}`
    : label

  return (
    <button
      aria-current={active ? 'page' : undefined}
      aria-haspopup="menu"
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Shift+F10 Control+D Meta+D Delete Backspace"
      aria-label={accessibleLabel}
      className="slidesSidebarThumbnail"
      aria-posinset={ordinal + 1}
      aria-selected={active}
      aria-setsize={total}
      data-active={active ? 'true' : 'false'}
      data-dragging={dragging ? 'true' : 'false'}
      data-drop-position={dropPosition ?? undefined}
      data-movable={movable ? 'true' : 'false'}
      data-outline-kind={outlineKind}
      data-overflow-count={overflowCount}
      data-overflow-index={overflowIndex}
      data-overlay-count={overlayCount}
      data-overlay-index={overlayIndex}
      data-logical-slide-index={logicalSlideIndex}
      data-page-index={page.pageIndex}
      data-thumbnail-render-generation={thumbnail?.renderGeneration}
      data-thumbnail-pixel-height={thumbnail?.pixelHeight}
      data-thumbnail-pixel-width={thumbnail?.pixelWidth}
      data-thumbnail-ppi={thumbnail
        ? Math.round(thumbnail.pixelWidth / page.pageSize.width * 72)
        : undefined}
      data-thumbnail-source-revision={thumbnail?.sourceRevision}
      draggable={movable}
      onClick={onActivate}
      onContextMenu={onContextMenu}
      onDragEnd={onDragEnd}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDragStart={onDragStart}
      onDrop={onDrop}
      ref={(element) => {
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
        {thumbnailSource ? (
          <img alt="" draggable={false} src={thumbnailSource} />
        ) : null}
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
        {overflowCount > 1 ? (
          <span
            className="slidesSidebarOverflowBadge"
            title={t('slides.overflowPosition', {
              current: overflowIndex + 1,
              total: overflowCount
            })}
          >
            ↳ {overflowIndex + 1}/{overflowCount}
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
