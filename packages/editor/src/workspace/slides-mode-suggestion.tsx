import IconPresentation from '@tabler/icons-react/dist/esm/icons/IconPresentation.mjs'
import { useCallback, useEffect, useRef, useState, type JSX } from 'react'

import type { CompileStatus } from '../editor/state'
import { useI18n } from '../app/locale'
import '../styles/suggestion-notice.css'

export const SLIDES_MODE_SUGGESTION_DURATION_MS = 6_500

const SLIDES_MODE_SUGGESTION_DISABLED_STORAGE_KEY =
  'tylina.slidesModeSuggestionDisabled'

type PageOrientation = 'unknown' | 'portrait' | 'landscape'

interface PageMetadata {
  pageSize: {
    width: number
    height: number
  }
}

interface SlidesModeSuggestion {
  visible: boolean
  disable(): void
  switchToSlidesMode(): void
}

export function useSlidesModeSuggestion({
  compileStatus,
  eligible,
  isSlidesModeEnabled,
  onEnable,
  pages,
  sessionKey
}: {
  compileStatus: CompileStatus
  eligible: boolean
  isSlidesModeEnabled: boolean
  onEnable(): void
  pages: PageMetadata[]
  sessionKey: string
}): SlidesModeSuggestion {
  const [disabled, setDisabled] = useState(readSlidesModeSuggestionDisabled)
  const [visible, setVisible] = useState(false)
  const previousObservationRef = useRef<{
    sessionKey: string
    orientation: PageOrientation
  }>({ sessionKey: '', orientation: 'unknown' })
  const orientation = resolveCompiledPageOrientation(compileStatus, pages)

  useEffect(() => {
    let previousObservation = previousObservationRef.current
    if (previousObservation.sessionKey !== sessionKey) {
      previousObservation = { sessionKey, orientation: 'unknown' }
      previousObservationRef.current = previousObservation
      setVisible(false)
    }

    if (orientation === 'unknown') return
    previousObservationRef.current = { sessionKey, orientation }

    if (!eligible || disabled || isSlidesModeEnabled || orientation !== 'landscape') {
      setVisible(false)
      return
    }

    if (previousObservation.orientation !== 'landscape') {
      setVisible(true)
    }
  }, [disabled, eligible, isSlidesModeEnabled, orientation, sessionKey])

  useEffect(() => {
    if (!visible) return
    const timeoutId = window.setTimeout(
      () => setVisible(false),
      SLIDES_MODE_SUGGESTION_DURATION_MS
    )
    return () => window.clearTimeout(timeoutId)
  }, [visible])

  const disable = useCallback(() => {
    persistSlidesModeSuggestionDisabled()
    setDisabled(true)
    setVisible(false)
  }, [])
  const switchToSlidesMode = useCallback(() => {
    setVisible(false)
    onEnable()
  }, [onEnable])

  return { visible, disable, switchToSlidesMode }
}

export function SlidesModeSuggestionNotice({
  suggestion
}: {
  suggestion: SlidesModeSuggestion
}): JSX.Element | null {
  const { t } = useI18n()
  if (!suggestion.visible) return null

  return (
    <div
      className="editorSuggestion slidesModeSuggestion"
      data-slides-mode-suggestion
      role="status"
    >
      <IconPresentation size={17} stroke={1.8} aria-hidden="true" />
      <span>{t('slides.suggestion.message')}</span>
      <div className="editorSuggestionActions slidesModeSuggestionActions">
        <button
          data-slides-mode-suggestion-action="switch"
          type="button"
          onClick={suggestion.switchToSlidesMode}
        >
          {t('slides.suggestion.switch')}
        </button>
        <button
          data-slides-mode-suggestion-action="never"
          type="button"
          onClick={suggestion.disable}
        >
          {t('slides.suggestion.never')}
        </button>
      </div>
    </div>
  )
}

function resolveCompiledPageOrientation(
  compileStatus: CompileStatus,
  pages: PageMetadata[]
): PageOrientation {
  if (compileStatus !== 'success') return 'unknown'
  const page = pages[0]
  if (!page) return 'unknown'
  const { width, height } = page.pageSize
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 'unknown'
  }
  return width > height ? 'landscape' : 'portrait'
}

function readSlidesModeSuggestionDisabled(): boolean {
  try {
    return window.localStorage.getItem(SLIDES_MODE_SUGGESTION_DISABLED_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

function persistSlidesModeSuggestionDisabled(): void {
  try {
    window.localStorage.setItem(SLIDES_MODE_SUGGESTION_DISABLED_STORAGE_KEY, 'true')
  } catch {
    // localStorage can be unavailable in constrained renderer environments.
  }
}
