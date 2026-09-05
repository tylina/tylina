import { useEffect, useState, type JSX } from 'react'

import type { PresenterAudienceApi, PresenterSession } from '@tylina/editor-host/presenter'
import { resolveAppLocale, translate } from '@tylina/editor-host/locale'
import { PresenterPageImage } from './page-image'
import { usePresenterKeyboard } from './keyboard'
import { PresenterPageJump } from './page-jump'

export function PresenterAudienceView({ api }: { api?: PresenterAudienceApi }): JSX.Element {
  const fallbackLocale = resolveAppLocale('system', navigator.language)
  const [session, setSession] = useState<PresenterSession | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    if (!api) {
      setLoadFailed(true)
      return
    }
    let disposed = false
    void api.getSession()
      .then((value) => {
        if (!disposed) setSession(value)
      })
      .catch(() => {
        if (!disposed) setLoadFailed(true)
      })
    const disposeState = api.onState((state) => {
      if (!state) {
        window.close()
        return
      }
      setSession((current) => current ? { ...current, state } : current)
    })
    return () => {
      disposed = true
      disposeState()
    }
  }, [api])

  if (!api || loadFailed) {
    return (
      <div className="presenterAudienceMessage">
        {translate(fallbackLocale, 'presenter.unavailable')}
      </div>
    )
  }
  if (!session) {
    return (
      <div className="presenterAudienceMessage">
        {translate(fallbackLocale, 'presenter.preparing')}
      </div>
    )
  }
  return <ActiveAudienceView api={api} session={session} />
}

function ActiveAudienceView({
  api,
  session
}: {
  api: PresenterAudienceApi
  session: PresenterSession
}): JSX.Element {
  const { deck, state } = session
  const t = (key: Parameters<typeof translate>[1]): string => translate(deck.locale, key)
  const currentPage = deck.pages[state.currentPage]
  const command = (command: Parameters<typeof api.command>[0]['command']): void => {
    void api.command({ sessionId: state.sessionId, command })
  }
  const stop = (): void => {
    void api.stop(state.sessionId)
  }
  const keyboard = usePresenterKeyboard({
    sessionId: state.sessionId,
    pageCount: state.pageCount,
    command,
    stop
  })

  return (
    <main
      className="presenterAudience"
      onPointerDown={(event) => {
        if (event.button !== 0 || keyboard.pageJumpOpen) return
        command({ kind: event.clientX < window.innerWidth / 3 ? 'previous' : 'next' })
      }}
    >
      <PresenterPageImage
        page={currentPage}
        className="presenterAudiencePage"
        alt={`Slide ${state.currentPage + 1}`}
      />
      <PresenterPageJump
        keyboard={keyboard}
        pageCount={state.pageCount}
        labels={{ title: t('presenter.goToSlide'), go: t('presenter.go') }}
      />
    </main>
  )
}
