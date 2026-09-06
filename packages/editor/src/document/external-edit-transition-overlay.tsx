import { useLayoutEffect, useRef, type JSX } from 'react'

import type { RenderedSelectionBox } from '@tylina/editor-host/document-intelligence'
import { createPageOverlaySelectionBox } from '../editor/state'

export function ExternalEditTransitionOverlay({
  boxes,
  pageIndex,
  pageSize,
  phase,
  motionKey = null
}: {
  boxes: readonly RenderedSelectionBox[]
  pageIndex: number
  pageSize: { width: number; height: number }
  phase: 'remove' | 'add' | null
  motionKey?: string | null
}): JSX.Element {
  const previous = useRef<{ key: string | null; page: number } | null>(null)
  const extend = phase === 'add' && motionKey !== null &&
    previous.current?.key === motionKey && previous.current.page === pageIndex
  useLayoutEffect(() => { previous.current = { key: motionKey, page: pageIndex } }, [motionKey, pageIndex])
  return (
    <>
      {boxes.filter((box) => box.pageIndex === pageIndex).map((box, index) => {
        const overlayBox = createPageOverlaySelectionBox({ box, pageSize })
        return (
          <span
            aria-hidden="true"
            className="externalEditTransitionBox"
            data-phase={phase ?? undefined}
            data-motion={extend ? 'extend' : undefined}
            data-testid="external-edit-transition-box"
            key={`${box.pageIndex}-${index}`}
            style={{
              height: `${overlayBox.heightPercent}%`,
              left: `${overlayBox.leftPercent}%`,
              top: `${overlayBox.topPercent}%`,
              width: `${overlayBox.widthPercent}%`
            }}
          />
        )
      })}
    </>
  )
}
