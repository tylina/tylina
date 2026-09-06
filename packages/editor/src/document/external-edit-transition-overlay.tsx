import type { JSX } from 'react'

import type { RenderedSelectionBox } from '@tylina/editor-host/document-intelligence'
import { createPageOverlaySelectionBox } from '../editor/state'

export function ExternalEditTransitionOverlay({
  boxes,
  pageIndex,
  pageSize,
  phase
}: {
  boxes: readonly RenderedSelectionBox[]
  pageIndex: number
  pageSize: { width: number; height: number }
  phase: 'remove' | 'add' | null
}): JSX.Element {
  return (
    <>
      {boxes.filter((box) => box.pageIndex === pageIndex).map((box, index) => {
        const overlayBox = createPageOverlaySelectionBox({ box, pageSize })
        return (
          <span
            aria-hidden="true"
            className="externalEditTransitionBox"
            data-phase={phase ?? undefined}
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
