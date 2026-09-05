import type { JSX } from 'react'

import type { RenderedPosition } from '@tylina/editor-host/document-intelligence'
import { createPageOverlayCaretBox } from '../editor/state'

export function DocumentCaretOverlay({
  position,
  pageSize,
  primary,
  mappingPending,
  presentationKey
}: {
  position: RenderedPosition
  pageSize: { width: number; height: number }
  primary: boolean
  mappingPending: boolean
  presentationKey: string | null
}): JSX.Element {
  const overlayBox = createPageOverlayCaretBox({ position, pageSize })
  const pulseKey = [
    position.pageIndex,
    position.x,
    position.y,
    position.height,
    presentationKey ?? 'no-presentation'
  ].join(':')

  return (
    <span
      aria-hidden="true"
      className="sourceCaret"
      data-mapping-pending={mappingPending ? 'true' : 'false'}
      data-primary={primary ? 'true' : 'false'}
      data-testid="source-caret"
      style={{
        height: `${overlayBox.heightPercent}%`,
        left: `${overlayBox.leftPercent}%`,
        top: `${overlayBox.topPercent}%`
      }}
    >
      <span className="sourceCaretPulse" key={`${pulseKey}:difference`} />
      <span
        className="sourceCaretContinuity"
        key={`${pulseKey}:continuity`}
      />
    </span>
  )
}

export function createDocumentCaretTrackKey({
  position,
  index,
  primary
}: {
  position: RenderedPosition
  index: number
  primary: boolean
}): string {
  return primary
    ? `primary:${position.pageIndex}`
    : `secondary:${position.pageIndex}:${index}`
}
