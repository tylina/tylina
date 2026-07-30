import type { JSX } from 'react'

import type { EditorState } from '../editor/state'
import type { DocumentFindOverlayBox } from './find/use-document-find'
import { createPageOverlaySelectionBox } from '../editor/state'
import { ExternalEditTransitionOverlay } from './external-edit-transition-overlay'

export function DocumentPageRangeOverlays({
  pageIndex,
  pageSize,
  findBoxes,
  nodeBoxes,
  selectionBoxes,
  externalEditTransitionBoxes,
  externalEditTransitionPhase,
  externalEditTransitionRevealKey
}: {
  pageIndex: number
  pageSize: { width: number; height: number }
  findBoxes: readonly DocumentFindOverlayBox[]
  nodeBoxes: EditorState['selectedRenderedSelectionBoxes']
  selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  externalEditTransitionBoxes: EditorState['selectedRenderedSelectionBoxes']
  externalEditTransitionPhase: 'remove' | 'add' | null
  externalEditTransitionRevealKey: string | null
}): JSX.Element {
  const primarySelectionBox = selectionBoxes[0]
  return (
    <>
      {nodeBoxes.filter((box) => box.pageIndex === pageIndex).map((box, index) => {
        const overlayBox = createPageOverlaySelectionBox({ box, pageSize })
        return (
          <span
            aria-hidden="true"
            className="documentNodePreviewBox"
            data-testid="document-node-preview-box"
            key={`node-${box.pageIndex}-${box.x}-${box.y}-${box.width}-${index}`}
            style={{
              height: `${overlayBox.heightPercent}%`,
              left: `${overlayBox.leftPercent}%`,
              top: `${overlayBox.topPercent}%`,
              width: `${overlayBox.widthPercent}%`
            }}
          />
        )
      })}
      <ExternalEditTransitionOverlay
        boxes={externalEditTransitionBoxes}
        pageIndex={pageIndex}
        pageSize={pageSize}
        phase={externalEditTransitionPhase}
        transitionKey={externalEditTransitionRevealKey}
      />
      {findBoxes.filter(({ box }) => box.pageIndex === pageIndex)
        .map(({ box, active }, index) => {
          const overlayBox = createPageOverlaySelectionBox({ box, pageSize })
          return (
            <span
              aria-hidden="true"
              className="documentFindBox"
              data-active={active ? 'true' : undefined}
              data-testid="document-find-box"
              key={`find-${box.pageIndex}-${box.x}-${box.y}-${box.width}-${index}`}
              style={{
                height: `${overlayBox.heightPercent}%`,
                left: `${overlayBox.leftPercent}%`,
                top: `${overlayBox.topPercent}%`,
                width: `${overlayBox.widthPercent}%`
              }}
            />
          )
        })}
      {selectionBoxes.filter((box) => box.pageIndex === pageIndex)
        .map((box, index) => {
          const overlayBox = createPageOverlaySelectionBox({ box, pageSize })
          return (
            <span
              aria-hidden="true"
              className="sourceSelectionBox"
              data-primary={primarySelectionBox === box ? 'true' : 'false'}
              data-testid="source-selection-box"
              key={`${box.pageIndex}-${box.x}-${box.y}-${box.width}-${index}`}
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
