import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type JSX,
  type KeyboardEvent
} from 'react'
import IconChevronLeft from '@tabler/icons-react/dist/esm/icons/IconChevronLeft.mjs'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import IconEye from '@tabler/icons-react/dist/esm/icons/IconEye.mjs'
import IconEyeOff from '@tabler/icons-react/dist/esm/icons/IconEyeOff.mjs'
import IconNotes from '@tabler/icons-react/dist/esm/icons/IconNotes.mjs'
import IconPresentation from '@tabler/icons-react/dist/esm/icons/IconPresentation.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import {
  applyPresenterPageAction,
  clampPresenterPageOrdinal,
  mapPresenterKeyboardShortcut,
  presenterPageNumberToOrdinal,
  type PresenterKeyboardAction
} from '../presenter/model'
import { useI18n } from '../app/locale'

export interface SlidesModePage {
  pageIndex: number
  pageSize: { width: number; height: number }
}

export interface SlidesModePageFocusRequest {
  key: string
  pageIndex: number
}

export interface SlidesModePageRevealRequest {
  key: number
  pageIndex: number
}

export interface SlidesModeController<T extends SlidesModePage> {
  enabled: boolean
  pages: readonly T[]
  currentOrdinal: number
  currentPage: T | null
  pageCount: number
  pageRevealRequest: SlidesModePageRevealRequest | null
  applyPageAction(action: PresenterKeyboardAction): void
  jumpToOrdinal(ordinal: number): void
}

export interface SlidesModeSpeakerNotesControls {
  supported: boolean
  canCreate: boolean
  visible: boolean
  onCreate: () => void
  onToggle: () => void
}

export function useSlidesModeController<T extends SlidesModePage>({
  enabled,
  pages,
  feedbackPageIndex,
  pageFocusRequest = null
}: {
  enabled: boolean
  pages: readonly T[]
  feedbackPageIndex: number | null
  pageFocusRequest?: SlidesModePageFocusRequest | null
}): SlidesModeController<T> {
  const [currentOrdinal, setCurrentOrdinal] = useState(0)
  const [pageRevealRequest, setPageRevealRequest] =
    useState<SlidesModePageRevealRequest | null>(null)
  const pageRevealSequenceRef = useRef(0)
  const wasEnabledRef = useRef(false)
  const lastFeedbackPageIndexRef = useRef<number | null>(feedbackPageIndex)
  const lastPageFocusRequestKeyRef = useRef<string | null>(null)
  const pageKey = useMemo(
    () => pages.map((page) => page.pageIndex).join(':'),
    [pages]
  )
  const requestedPageFocusKey = pageFocusRequest?.key ?? null
  const requestedPageIndex = pageFocusRequest?.pageIndex ?? null
  const activeOrdinal = clampPresenterPageOrdinal(currentOrdinal, pages.length)

  useEffect(() => {
    const wasEnabled = wasEnabledRef.current
    const feedbackChanged = feedbackPageIndex !== lastFeedbackPageIndexRef.current
    wasEnabledRef.current = enabled
    lastFeedbackPageIndexRef.current = feedbackPageIndex

    const requestedOrdinal = pages.findIndex(
      (page) => page.pageIndex === requestedPageIndex
    )
    if (requestedPageFocusKey !== null) {
      if (
        requestedPageFocusKey !== lastPageFocusRequestKeyRef.current &&
        requestedOrdinal >= 0
      ) {
        lastPageFocusRequestKeyRef.current = requestedPageFocusKey
        setCurrentOrdinal(requestedOrdinal)
        setPageRevealRequest({
          key: ++pageRevealSequenceRef.current,
          pageIndex: pages[requestedOrdinal]!.pageIndex
        })
      }
      return
    }

    if (!enabled) return

    const feedbackOrdinal = pages.findIndex(
      (page) => page.pageIndex === feedbackPageIndex
    )
    if ((!wasEnabled || feedbackChanged) && feedbackOrdinal >= 0) {
      setCurrentOrdinal(feedbackOrdinal)
      return
    }

    setCurrentOrdinal((ordinal) => clampPresenterPageOrdinal(ordinal, pages.length))
  }, [
    enabled,
    feedbackPageIndex,
    pageKey,
    pages,
    requestedPageFocusKey,
    requestedPageIndex
  ])

  return {
    enabled,
    pages,
    currentOrdinal: activeOrdinal,
    currentPage: pages[activeOrdinal] ?? null,
    pageCount: pages.length,
    pageRevealRequest,
    applyPageAction(action) {
      setCurrentOrdinal((ordinal) => applyPresenterPageAction({
        currentOrdinal: ordinal,
        pageCount: pages.length,
        action
      }))
    },
    jumpToOrdinal(ordinal) {
      const nextOrdinal = clampPresenterPageOrdinal(ordinal, pages.length)
      setCurrentOrdinal(nextOrdinal)
      const page = pages[nextOrdinal]
      if (page) {
        setPageRevealRequest({
          key: ++pageRevealSequenceRef.current,
          pageIndex: page.pageIndex
        })
      }
    }
  }
}

export function SlidesModeControls({
  controller,
  presenterAvailable = false,
  speakerNotes,
  onEnterPresenter,
  onExit
}: {
  controller: SlidesModeController<SlidesModePage>
  presenterAvailable?: boolean
  speakerNotes?: SlidesModeSpeakerNotesControls
  onEnterPresenter?: (pageOrdinal: number) => void
  onExit?: () => void
}): JSX.Element | null {
  const { t } = useI18n()
  const toolbarRef = useRef<HTMLDivElement>(null)
  const jumpInputRef = useRef<HTMLInputElement>(null)
  const [pageJumpOpen, setPageJumpOpen] = useState(false)
  const [pageJumpValue, setPageJumpValue] = useState('')

  useEffect(() => {
    if (pageJumpOpen) {
      jumpInputRef.current?.focus({ preventScroll: true })
      jumpInputRef.current?.select()
    }
  }, [pageJumpOpen])

  if (!controller.enabled || controller.pageCount === 0) {
    return null
  }

  const atFirstPage = controller.currentOrdinal === 0
  const atLastPage = controller.currentOrdinal === controller.pageCount - 1
  const openPageJump = (): void => {
    setPageJumpValue(String(controller.currentOrdinal + 1))
    setPageJumpOpen(true)
  }
  const closePageJump = (): void => {
    setPageJumpOpen(false)
    setPageJumpValue('')
    toolbarRef.current?.focus({ preventScroll: true })
  }
  const submitPageJump = (event?: FormEvent): void => {
    event?.preventDefault()
    const pageNumber = Number(pageJumpValue)
    if (!Number.isFinite(pageNumber) || pageNumber < 1) {
      return
    }
    controller.jumpToOrdinal(
      presenterPageNumberToOrdinal(pageNumber, controller.pageCount)
    )
    closePageJump()
  }
  const handleToolbarKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (pageJumpOpen) {
      return
    }
    const action = mapPresenterKeyboardShortcut(event)
    if (!action) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (action === 'toggle-fullscreen') {
      if (presenterAvailable) onEnterPresenter?.(controller.currentOrdinal)
      return
    }
    if (action === 'exit-presenter') {
      onExit?.()
      return
    }
    if (action === 'open-page-jump') {
      openPageJump()
      return
    }
    controller.applyPageAction(action)
  }

  return (
    <div
      aria-label={t('menu.slidesMode')}
      className="slidesModeControls"
      data-document-interactive="true"
      data-testid="slides-mode-controls"
      onKeyDown={handleToolbarKeyDown}
      ref={toolbarRef}
      role="toolbar"
      tabIndex={0}
    >
      <button
        aria-disabled={atFirstPage}
        aria-label={t('presenter.previous')}
        onClick={() => {
          if (!atFirstPage) controller.applyPageAction('previous-page')
        }}
        type="button"
      >
        <IconChevronLeft aria-hidden="true" size={16} stroke={1.8} />
      </button>
      {pageJumpOpen ? (
        <form className="slidesModePageJump" onSubmit={submitPageJump}>
          <input
            aria-label={t('presenter.goToSlide')}
            inputMode="numeric"
            onChange={(event) => setPageJumpValue(event.currentTarget.value)}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key === 'Escape') {
                event.preventDefault()
                closePageJump()
              }
            }}
            ref={jumpInputRef}
            type="text"
            value={pageJumpValue}
          />
          <span>/ {controller.pageCount}</span>
        </form>
      ) : (
        <button
          aria-label={t('presenter.goToSlide')}
          className="slidesModePageNumber"
          onClick={openPageJump}
          type="button"
        >
          <span aria-live="polite">{controller.currentOrdinal + 1}</span>
          <span>/</span>
          <span>{controller.pageCount}</span>
        </button>
      )}
      <button
        aria-disabled={atLastPage}
        aria-label={t('presenter.next')}
        onClick={() => {
          if (!atLastPage) controller.applyPageAction('next-page')
        }}
        type="button"
      >
        <IconChevronRight aria-hidden="true" size={16} stroke={1.8} />
      </button>
      {speakerNotes?.supported ? (
        <>
          <span aria-hidden="true" className="slidesModeControlsSeparator" />
          <button
            aria-label={t('slides.notes.add')}
            data-action="add-speaker-note"
            disabled={!speakerNotes.canCreate}
            onClick={speakerNotes.onCreate}
            title={t('slides.notes.add')}
            type="button"
          >
            <IconNotes aria-hidden="true" size={15} stroke={1.8} />
          </button>
          <button
            aria-label={speakerNotes.visible
              ? t('slides.notes.hide')
              : t('slides.notes.show')}
            aria-pressed={speakerNotes.visible}
            data-action="toggle-speaker-notes"
            onClick={speakerNotes.onToggle}
            title={speakerNotes.visible
              ? t('slides.notes.hide')
              : t('slides.notes.show')}
            type="button"
          >
            {speakerNotes.visible
              ? <IconEye aria-hidden="true" size={15} stroke={1.8} />
              : <IconEyeOff aria-hidden="true" size={15} stroke={1.8} />}
          </button>
        </>
      ) : null}
      {onEnterPresenter || onExit ? (
        <span aria-hidden="true" className="slidesModeControlsSeparator" />
      ) : null}
      {onEnterPresenter ? (
        <button
          aria-label={t('slides.enterPresenter')}
          disabled={!presenterAvailable}
          onClick={() => onEnterPresenter(controller.currentOrdinal)}
          title={t('slides.enterPresenter')}
          type="button"
        >
          <IconPresentation aria-hidden="true" size={15} stroke={1.8} />
        </button>
      ) : null}
      {onExit ? (
        <button
          aria-label={t('slides.exit')}
          onClick={onExit}
          title={t('slides.exit')}
          type="button"
        >
          <IconX aria-hidden="true" size={15} stroke={1.8} />
        </button>
      ) : null}
    </div>
  )
}
