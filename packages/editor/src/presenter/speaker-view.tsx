import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import IconArrowsMaximize from '@tabler/icons-react/dist/esm/icons/IconArrowsMaximize.mjs'
import IconChevronLeft from '@tabler/icons-react/dist/esm/icons/IconChevronLeft.mjs'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import IconPlayerStop from '@tabler/icons-react/dist/esm/icons/IconPlayerStop.mjs'
import IconPresentation from '@tabler/icons-react/dist/esm/icons/IconPresentation.mjs'

import type { PresenterController } from './use-presenter-controller'
import { PresenterPageImage } from './page-image'
import { usePresenterKeyboard } from './keyboard'
import { PresenterPageJump } from './page-jump'
import { useI18n } from '../app/locale'
import { useDialogFocus } from '../app/use-dialog-focus'
import { EngineOperationNotice } from '../app/engine-operation-notice'

export function PresenterSpeakerView({
  controller
}: {
  controller: PresenterController
}): JSX.Element | null {
  const { t } = useI18n()
  const dialog = useRef<HTMLDivElement>(null)
  useDialogFocus(controller.stage !== 'idle', dialog, controller.stage === 'error' ? controller.closeError : controller.stop)
  if (controller.stage === 'idle') return null
  return <div className="presenterSpeakerOverlay" role="dialog" aria-modal="true"
    aria-label={t('presenter.presentation')} ref={dialog} tabIndex={-1}>
    {controller.stage === 'user-action-required' ? (
      <div className="presenterPreparing" role="status">
        <IconPresentation size={30} stroke={1.5} />
        <strong>{t('presenter.ready')}</strong>
        <span>{t('presenter.userGesture')}</span>
        <div className="presenterErrorActions">
          <button type="button" onClick={controller.stop}>{t('common.cancel')}</button>
          <button type="button" className="isPrimary" onClick={() => void controller.start()}>{t('presenter.start')}</button>
        </div>
      </div>
    ) : controller.stage === 'preparing' ? (
      <div className="presenterPreparing" role="status">
        <IconPresentation size={30} stroke={1.5} />
        <strong>{t('presenter.preparing')}</strong>
        <span>{t('presenter.preparingDetail')}</span>
        <div className="presenterErrorActions"><button type="button" onClick={controller.stop}>{t('common.cancel')}</button></div>
      </div>
    ) : controller.stage === 'error' ? (
      <div className="presenterPreparing" role="alert">
        <IconPresentation size={30} stroke={1.5} />
        <strong>{t('presenter.failed')}</strong>
        <span>{controller.error}</span>
        <div className="presenterErrorActions">
          <button type="button" onClick={controller.closeError}>{t('common.close')}</button>
          <button type="button" className="isPrimary" onClick={() => void controller.start()}>
            {t('presenter.retry')}
          </button>
        </div>
      </div>
    ) : controller.deck && controller.presenterState ? <ActiveSpeakerView controller={controller} /> : null}
    <EngineOperationNotice />
  </div>
}

function ActiveSpeakerView({ controller }: { controller: PresenterController }): JSX.Element {
  const { t } = useI18n()
  const surface = useRef<HTMLDivElement>(null)
  useEffect(() => { surface.current?.focus() }, [])
  const { deck, presenterState } = controller
  if (!deck || !presenterState) throw new Error('Active presenter has no deck')
  const currentPage = deck.pages[presenterState.currentPage]
  const nextPage = deck.pages[presenterState.currentPage + 1] ?? null
  const notes = deck.notesByPageIndex[String(currentPage.pageIndex)]?.trim() ?? ''
  const elapsed = useElapsedTime(presenterState.startedAt)
  const keyboard = usePresenterKeyboard({
    sessionId: presenterState.sessionId,
    pageCount: presenterState.pageCount,
    command: controller.command,
    stop: controller.stop
  })

  return (
    <div className="presenterSpeaker" data-testid="presenter-speaker" ref={surface} tabIndex={-1}>
      <header className="presenterSpeakerHeader">
        <div>
          <IconPresentation size={20} stroke={1.7} />
          <strong>{deck.title || t('presenter.presentation')}</strong>
        </div>
        <div className="presenterSpeakerStatus">
          <span>{elapsed}</span>
          <span>{presenterState.currentPage + 1} / {presenterState.pageCount}</span>
          <span>{presenterState.audienceFullscreen
            ? t('presenter.audienceFullscreen')
            : t('presenter.audienceWindowed')}</span>
        </div>
        <div className="presenterSpeakerActions">
          <button type="button" title={t('presenter.previous')} disabled={presenterState.currentPage === 0} onClick={() => controller.command({ kind: 'previous' })}>
            <IconChevronLeft size={18} stroke={1.8} />
          </button>
          <button type="button" title={t('presenter.next')} disabled={presenterState.currentPage === presenterState.pageCount - 1} onClick={() => controller.command({ kind: 'next' })}>
            <IconChevronRight size={18} stroke={1.8} />
          </button>
          <button type="button" title={t('presenter.toggleFullscreen')} onClick={() => controller.command({ kind: 'toggle-fullscreen' })}>
            <IconArrowsMaximize size={17} stroke={1.8} />
          </button>
          <button type="button" title={t('presenter.end')} onClick={controller.stop}>
            <IconPlayerStop size={17} stroke={1.8} />
          </button>
        </div>
      </header>

      <div className="presenterSpeakerBody">
        <section className="presenterCurrentSlide" aria-label={t('presenter.currentSlide')}>
          <PresenterPageImage
            page={currentPage}
            alt={t('presenter.slide', { number: presenterState.currentPage + 1 })}
          />
        </section>
        <aside className="presenterSpeakerRail">
          <section className="presenterNextSlide">
            <h2>{t('presenter.nextHeading')}</h2>
            {nextPage ? (
              <PresenterPageImage
                page={nextPage}
                alt={t('presenter.slide', { number: presenterState.currentPage + 2 })}
              />
            ) : (
              <div className="presenterEndCard">{t('presenter.endCard')}</div>
            )}
          </section>
          <section className="presenterNotes">
            <h2>{t('presenter.notes')}</h2>
            <div>{notes || t('presenter.noNotes')}</div>
          </section>
          <p className="presenterKeyHint">{t('presenter.keys')}</p>
        </aside>
      </div>
      <PresenterPageJump
        keyboard={keyboard}
        pageCount={presenterState.pageCount}
        labels={{ title: t('presenter.goToSlide'), go: t('presenter.go') }}
      />
    </div>
  )
}

function useElapsedTime(startedAt: number): string {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [startedAt])
  return useMemo(() => {
    const elapsedSeconds = Math.max(0, Math.floor((now - startedAt) / 1000))
    const hours = Math.floor(elapsedSeconds / 3600)
    const minutes = Math.floor((elapsedSeconds % 3600) / 60)
    const seconds = elapsedSeconds % 60
    return hours > 0
      ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
      : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }, [now, startedAt])
}
