import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, JSX } from 'react'

import {
  createSourceLensOverlayAnchor,
  type DocumentArrowDirection,
  type EditorState
} from '../editor/state'
import {
  shouldAutoTriggerSourceLensSuggest,
  type SourceLensDraft,
  type SourceLensHistoryRequest,
  type SourceLensTextSelection
} from './model'
import {
  createSourceLensEditorLayout,
  createSourceLensEditorSizing,
  SOURCE_LENS_ACTION_GAP_PX,
  SOURCE_LENS_DOCUMENT_GAP_PX,
  SOURCE_LENS_DOCUMENT_MARGIN_PX,
  SOURCE_LENS_MAX_HEIGHT_PX,
  type SourceLensEditorLayout
} from './layout'
import { SourceLensMonacoEditor } from './monaco/editor-ui'
import type { SourceLensLanguageContext } from './language-context'
import type { SourceEditorDiagnosticMarker } from '../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import { isSourceLensOwnedFocusTarget } from './owned-focus'

export function SourceLensButton({
  anchorBox,
  pageSize,
  onOpenSourceLens
}: {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  pageSize: { width: number; height: number }
  onOpenSourceLens: () => void
}): JSX.Element {
  const anchor = createSourceLensOverlayAnchor({ box: anchorBox, pageSize })

  return (
    <button
      className="sourceLensButton"
      data-testid="source-lens-button"
      data-source-lens-horizontal={anchor.horizontalPlacement}
      data-source-lens-vertical={anchor.verticalPlacement}
      type="button"
      title="Edit source range"
      aria-label="Edit selected source range"
      style={{
        left: `${anchor.leftPercent}%`,
        top: `${anchor.topPercent}%`
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onOpenSourceLens()
      }}
    >
      {'{}'}
    </button>
  )
}

export function SourceLensEditor({
  anchorBox,
  selectionBoxes,
  pageSize,
  value,
  historyRequest,
  hasOwnedToolFocus = false,
  initialSelection,
  triggerKind,
  canCommit,
  languageContext,
  isLanguageServiceDocumentSynced,
  languageServiceSession,
  diagnosticMarkers,
  onChange,
  onCommit,
  onCancel,
  onRequestFinish
}: {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  selectionBoxes?: EditorState['selectedRenderedSelectionBoxes']
  pageSize: { width: number; height: number }
  value: string
  historyRequest: SourceLensHistoryRequest | null
  hasOwnedToolFocus?: boolean
  initialSelection?: SourceLensTextSelection
  triggerKind?: SourceLensDraft['triggerKind']
  canCommit: boolean
  languageContext: SourceLensLanguageContext | null
  isLanguageServiceDocumentSynced: boolean
  languageServiceSession: SourceEditorLanguageServiceSession | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  onChange: (value: string) => void
  onCommit: () => void
  onCancel: () => void
  onRequestFinish: (direction?: DocumentArrowDirection) => void
}): JSX.Element {
  const sourceLensRef = useRef<HTMLFormElement>(null)
  const sourceLensActionsRef = useRef<HTMLDivElement>(null)
  const pointerDownInsideRef = useRef(false)
  const anchor = createSourceLensOverlayAnchor({ box: anchorBox, pageSize })
  const selectionBoxesKey =
    selectionBoxes
      ?.map((box) => `${box.pageIndex}:${box.x}:${box.y}:${box.width}:${box.height}`)
      .join('|') ?? ''
  const [sourceLensLayout, setSourceLensLayout] =
    useState<SourceLensEditorLayout | null>(null)
  const sourceLensSizing = createSourceLensEditorSizing({ value })
  const sourceLensStyle: CSSProperties & {
    '--source-lens-width-ch': string
    '--source-lens-max-width': string
    '--source-lens-max-height': string
  } = {
    left: sourceLensLayout
      ? `${sourceLensLayout.leftPx}px`
      : `${SOURCE_LENS_DOCUMENT_MARGIN_PX}px`,
    top: sourceLensLayout
      ? `${sourceLensLayout.topPx}px`
      : `${SOURCE_LENS_DOCUMENT_MARGIN_PX}px`,
    opacity: sourceLensLayout ? undefined : 0,
    pointerEvents: sourceLensLayout ? undefined : 'none',
    '--source-lens-width-ch': `${sourceLensSizing.widthCh}ch`,
    '--source-lens-max-width': sourceLensLayout
      ? `${sourceLensLayout.maxWidthPx}px`
      : `calc(100% - ${SOURCE_LENS_DOCUMENT_MARGIN_PX * 2}px)`,
    '--source-lens-max-height': sourceLensLayout
      ? `${sourceLensLayout.maxHeightPx}px`
      : `${SOURCE_LENS_MAX_HEIGHT_PX}px`
  }

  useLayoutEffect(() => {
    const sourceLens = sourceLensRef.current
    const sourceLensActions = sourceLensActionsRef.current
    const pageElement = sourceLens?.parentElement
    if (!sourceLens || !pageElement) {
      return
    }

    let animationFrame = 0
    const measure = (): void => {
      const sourceLensRect = sourceLens.getBoundingClientRect()
      const sourceLensActionsRect = sourceLensActions?.getBoundingClientRect()
      const pageRect = pageElement.getBoundingClientRect()
      const documentSurfaceRect =
        pageElement.closest('.documentSurface')?.getBoundingClientRect() ?? pageRect
      const nextLayout = createSourceLensEditorLayout({
        pageRect: {
          width: pageRect.width,
          height: pageRect.height
        },
        documentViewportRect: {
          x: documentSurfaceRect.left - pageRect.left,
          y: documentSurfaceRect.top - pageRect.top,
          width: documentSurfaceRect.width,
          height: documentSurfaceRect.height
        },
        pageSize,
        anchorBox,
        avoidanceBoxes: selectionBoxes,
        lensSize: {
          width: sourceLensRect.width,
          height: sourceLensRect.height
        },
        actionRailSize: sourceLensActionsRect
          ? {
              width: sourceLensActionsRect.width,
              height: sourceLensActionsRect.height
            }
          : undefined,
        marginPx: SOURCE_LENS_DOCUMENT_MARGIN_PX,
        gapPx: SOURCE_LENS_DOCUMENT_GAP_PX,
        actionGapPx: SOURCE_LENS_ACTION_GAP_PX
      })

      setSourceLensLayout((currentLayout) =>
        currentLayout &&
        currentLayout.leftPx === nextLayout.leftPx &&
        currentLayout.topPx === nextLayout.topPx &&
        currentLayout.widthPx === nextLayout.widthPx &&
        currentLayout.maxWidthPx === nextLayout.maxWidthPx &&
        currentLayout.maxHeightPx === nextLayout.maxHeightPx &&
        currentLayout.verticalPlacement === nextLayout.verticalPlacement
          ? currentLayout
          : nextLayout
      )
    }
    const scheduleMeasure = (): void => {
      window.cancelAnimationFrame(animationFrame)
      animationFrame = window.requestAnimationFrame(measure)
    }

    measure()

    const resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleMeasure)
    resizeObserver?.observe(sourceLens)
    if (sourceLensActions) {
      resizeObserver?.observe(sourceLensActions)
    }
    resizeObserver?.observe(pageElement)
    const documentSurface = pageElement.closest('.documentSurface')
    if (documentSurface instanceof Element) {
      resizeObserver?.observe(documentSurface)
    }
    window.addEventListener('resize', scheduleMeasure)

    return () => {
      window.cancelAnimationFrame(animationFrame)
      resizeObserver?.disconnect()
      window.removeEventListener('resize', scheduleMeasure)
    }
  }, [
    anchorBox.x,
    anchorBox.y,
    anchorBox.width,
    anchorBox.height,
    selectionBoxesKey,
    pageSize.width,
    pageSize.height,
    value,
    sourceLensSizing.rowCount,
    sourceLensSizing.widthCh,
  ])

  const isSourceLensMeasured = sourceLensLayout !== null

  return (
    <form
      className="sourceLens"
      data-testid="source-lens"
      data-source-lens-measured={isSourceLensMeasured ? 'true' : 'false'}
      data-source-lens-horizontal={anchor.horizontalPlacement}
      data-source-lens-owned-tool-active={hasOwnedToolFocus ? 'true' : undefined}
      data-source-lens-size={sourceLensSizing.size}
      data-source-lens-vertical={
        sourceLensLayout?.verticalPlacement ?? anchor.verticalPlacement
      }
      ref={sourceLensRef}
      style={sourceLensStyle}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget
        if (
          pointerDownInsideRef.current ||
          (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) ||
          isSourceLensOwnedFocusTarget(nextTarget)
        ) {
          return
        }

        onRequestFinish()
      }}
      onPointerDown={(event) => {
        pointerDownInsideRef.current = true
        window.setTimeout(() => {
          pointerDownInsideRef.current = false
        }, 0)
        event.stopPropagation()
      }}
      onKeyDown={(event) => event.stopPropagation()}
      onSubmit={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (canCommit) {
          onCommit()
        }
      }}
    >
      <SourceLensMonacoEditor
        value={value}
        historyRequest={historyRequest}
        rowCount={sourceLensSizing.rowCount}
        initialSelection={initialSelection}
        shouldFocus={isSourceLensMeasured}
        autoTriggerSuggest={shouldAutoTriggerSourceLensSuggest(triggerKind)}
        languageContext={languageContext}
        isLanguageServiceDocumentSynced={isLanguageServiceDocumentSynced}
        languageServiceSession={languageServiceSession}
        diagnosticMarkers={diagnosticMarkers}
        onChange={onChange}
        onCommit={onCommit}
        onCancel={onCancel}
        onRequestFinish={onRequestFinish}
      />
      <div className="sourceLensActions" ref={sourceLensActionsRef}>
        <button
          className="sourceLensAction sourceLensActionCommit"
          data-testid="source-lens-commit"
          disabled={!canCommit}
          type="submit"
          title="Commit"
          aria-label="Commit source lens edit"
        >
          <span className="sourceLensActionIcon" aria-hidden="true">
            {'✓'}
          </span>
        </button>
        <button
          className="sourceLensAction sourceLensActionCancel"
          data-testid="source-lens-cancel"
          type="button"
          title="Cancel"
          aria-label="Cancel source lens edit"
          onClick={onCancel}
        >
          <span className="sourceLensActionIcon" aria-hidden="true">
            {'×'}
          </span>
        </button>
      </div>
    </form>
  )
}
