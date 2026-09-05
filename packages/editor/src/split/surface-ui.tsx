import { useEffect, useRef, useState } from 'react'
import type {
  CSSProperties,
  JSX,
  KeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode
} from 'react'

import {
  DEFAULT_SPLIT_SOURCE_RATIO,
  SPLIT_SOURCE_RATIO_STORAGE_KEY,
  clampSplitSourceRatio,
  createSplitSourceRatioFromPointer,
  parseStoredSplitSourceRatio,
  serializeSplitSourceRatio
} from './layout'
import { useI18n } from '../app/locale'

export function SplitSurface({
  sourcePane,
  documentPane
}: {
  sourcePane: ReactNode
  documentPane: ReactNode
}): JSX.Element {
  const { t } = useI18n()
  const [splitSourceRatio, setSplitSourceRatio] = useState(readInitialSplitSourceRatio)
  const [isSplitResizing, setIsSplitResizing] = useState(false)
  const splitSurfaceRef = useRef<HTMLDivElement | null>(null)
  const splitSurfaceStyle = {
    '--split-source-ratio': String(splitSourceRatio)
  } as CSSProperties

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SPLIT_SOURCE_RATIO_STORAGE_KEY,
        serializeSplitSourceRatio(splitSourceRatio)
      )
    } catch {
      // localStorage can be unavailable in restricted runtimes; Split still works per session.
    }
  }, [splitSourceRatio])

  return (
    <div
      ref={splitSurfaceRef}
      className="splitSurface"
      data-resizing={isSplitResizing ? 'true' : 'false'}
      style={splitSurfaceStyle}
    >
      {sourcePane}
      <div
        className="splitResizeHandle"
        role="separator"
        tabIndex={0}
        aria-label={t('split.resize')}
        aria-orientation="vertical"
        aria-valuemin={20}
        aria-valuemax={80}
        aria-valuenow={Math.round(splitSourceRatio * 100)}
        onPointerDown={handleSplitResizePointerDown}
        onPointerMove={handleSplitResizePointerMove}
        onPointerUp={handleSplitResizePointerEnd}
        onPointerCancel={handleSplitResizePointerEnd}
        onKeyDown={handleSplitResizeHandleKeyDown}
      />
      {documentPane}
    </div>
  )

  function handleSplitResizePointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    event.preventDefault()
    event.stopPropagation()
    setIsSplitResizing(true)
    event.currentTarget.setPointerCapture(event.pointerId)
    updateSplitSourceRatioFromClientX(event.clientX)
  }

  function handleSplitResizePointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      return
    }

    event.preventDefault()
    updateSplitSourceRatioFromClientX(event.clientX)
  }

  function handleSplitResizePointerEnd(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setIsSplitResizing(false)
  }

  function handleSplitResizeHandleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const step = event.shiftKey ? 0.05 : 0.025
    let delta = 0

    if (event.key === 'ArrowLeft') {
      delta = -step
    } else if (event.key === 'ArrowRight') {
      delta = step
    } else if (event.key === 'Home') {
      delta = -1
    } else if (event.key === 'End') {
      delta = 1
    } else {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    const containerWidth =
      splitSurfaceRef.current?.getBoundingClientRect().width ?? window.innerWidth
    setSplitSourceRatio((currentRatio) =>
      clampSplitSourceRatio(currentRatio + delta, containerWidth)
    )
  }

  function updateSplitSourceRatioFromClientX(clientX: number): void {
    const rect = splitSurfaceRef.current?.getBoundingClientRect()
    if (!rect) {
      return
    }

    setSplitSourceRatio(
      createSplitSourceRatioFromPointer({
        clientX,
        containerLeft: rect.left,
        containerWidth: rect.width
      })
    )
  }
}

function readInitialSplitSourceRatio(): number {
  try {
    return parseStoredSplitSourceRatio(
      window.localStorage.getItem(SPLIT_SOURCE_RATIO_STORAGE_KEY),
      window.innerWidth
    )
  } catch {
    return DEFAULT_SPLIT_SOURCE_RATIO
  }
}
