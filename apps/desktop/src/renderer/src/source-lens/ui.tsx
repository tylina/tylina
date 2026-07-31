import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, JSX, PointerEvent as ReactPointerEvent } from 'react'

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
  createSourceLensResizedFrame,
  createSourceLensEditorSizing,
  SOURCE_LENS_ACTION_GAP_PX,
  SOURCE_LENS_DOCUMENT_GAP_PX,
  SOURCE_LENS_DOCUMENT_MARGIN_PX,
  SOURCE_LENS_MAX_HEIGHT_PX,
  type SourceLensResizeCorner,
  type SourceLensResizeFrame,
  type SourceLensEditorLayout
} from './layout'
import { SourceLensMonacoEditor } from './monaco/editor-ui'
import type { SourceLensLanguageContext } from './language-context'
import type { SourceEditorDiagnosticMarker } from '../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import { isSourceLensOwnedFocusTarget } from './owned-focus'
import { useI18n } from '../app/locale'

export function SourceLensEditor({
  anchorBox,
  selectionBoxes,
  pageSize,
  value,
  historyRequest,
  pendingFinish,
  planningFailed = false,
  hasOwnedToolFocus = false,
  initialSelection,
  initialHistoryValue,
  initialHistorySelection,
  triggerKind,
  canCommit,
  languageContext,
  isLanguageServiceDocumentSynced,
  languageServiceSession,
  diagnosticMarkers,
  onChange,
  onCommit,
  onCancel,
  onDismiss,
  onRequestFinish
}: {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  selectionBoxes?: EditorState['selectedRenderedSelectionBoxes']
  pageSize: { width: number; height: number }
  value: string
  historyRequest: SourceLensHistoryRequest | null
  pendingFinish: boolean
  planningFailed?: boolean
  hasOwnedToolFocus?: boolean
  initialSelection?: SourceLensTextSelection
  initialHistoryValue?: string
  initialHistorySelection?: SourceLensTextSelection
  triggerKind?: SourceLensDraft['triggerKind']
  canCommit: boolean
  languageContext: SourceLensLanguageContext | null
  isLanguageServiceDocumentSynced: boolean
  languageServiceSession: SourceEditorLanguageServiceSession | null
  diagnosticMarkers: SourceEditorDiagnosticMarker[]
  onChange: (value: string) => void
  onCommit: () => void
  onCancel: () => void
  onDismiss: () => void
  onRequestFinish: (direction?: DocumentArrowDirection) => void
}): JSX.Element {
  const { t } = useI18n()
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
  const [manualFrame, setManualFrame] = useState<SourceLensResizeFrame | null>(null)
  const sourceLensSizing = createSourceLensEditorSizing({ value })
  const sourceLensStyle: CSSProperties & {
    '--source-lens-width-ch': string
    '--source-lens-max-width': string
    '--source-lens-max-height': string
  } = {
    left: manualFrame
      ? `${manualFrame.leftPx}px`
      : sourceLensLayout
      ? `${sourceLensLayout.leftPx}px`
      : `${SOURCE_LENS_DOCUMENT_MARGIN_PX}px`,
    top: manualFrame
      ? `${manualFrame.topPx}px`
      : sourceLensLayout
      ? `${sourceLensLayout.topPx}px`
      : `${SOURCE_LENS_DOCUMENT_MARGIN_PX}px`,
    opacity: sourceLensLayout ? undefined : 0,
    pointerEvents: sourceLensLayout ? undefined : 'none',
    '--source-lens-width-ch': `${sourceLensSizing.widthCh}ch`,
    '--source-lens-max-width': sourceLensLayout
      ? `${sourceLensLayout.maxWidthPx}px`
      : `calc(100% - ${SOURCE_LENS_DOCUMENT_MARGIN_PX * 2}px)`,
    '--source-lens-max-height': manualFrame
      ? `${manualFrame.editorHeightPx}px`
      : sourceLensLayout
        ? `${sourceLensLayout.maxHeightPx}px`
        : `${SOURCE_LENS_MAX_HEIGHT_PX}px`,
    width: manualFrame ? `${manualFrame.widthPx}px` : undefined
  }

  const startResize = (
    corner: SourceLensResizeCorner,
    event: ReactPointerEvent<HTMLButtonElement>
  ): void => {
    if (event.button !== 0) return
    const sourceLens = sourceLensRef.current
    const editor = sourceLens?.querySelector<HTMLElement>('.sourceLensMonacoEditor')
    const pageElement = sourceLens?.parentElement
    if (!sourceLens || !editor || !pageElement) return

    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    const startX = event.clientX
    const startY = event.clientY
    const sourceLensRect = sourceLens.getBoundingClientRect()
    const editorRect = editor.getBoundingClientRect()
    const pageRect = pageElement.getBoundingClientRect()
    const documentSurfaceRect =
      pageElement.closest('.documentSurface')?.getBoundingClientRect() ?? pageRect
    const sourceLensActionsRect = sourceLensActionsRef.current?.getBoundingClientRect()
    const nonEditorHeight = Math.max(0, sourceLensRect.height - editorRect.height)
    const actionRailWidth = sourceLensActionsRect?.width ?? 0
    const actionGap = actionRailWidth > 0 ? SOURCE_LENS_ACTION_GAP_PX : 0
    const startFrame: SourceLensResizeFrame = {
      leftPx: sourceLensRect.left - pageRect.left,
      topPx: sourceLensRect.top - pageRect.top,
      widthPx: sourceLensRect.width,
      editorHeightPx: editorRect.height
    }
    const bounds = {
      leftPx: documentSurfaceRect.left - pageRect.left + SOURCE_LENS_DOCUMENT_MARGIN_PX,
      topPx: documentSurfaceRect.top - pageRect.top + SOURCE_LENS_DOCUMENT_MARGIN_PX,
      rightPx: documentSurfaceRect.right - pageRect.left -
        SOURCE_LENS_DOCUMENT_MARGIN_PX - actionRailWidth - actionGap,
      bottomPx: documentSurfaceRect.bottom - pageRect.top -
        SOURCE_LENS_DOCUMENT_MARGIN_PX
    }
    const resizeTarget = event.currentTarget

    const handlePointerMove = (pointerEvent: PointerEvent): void => {
      if (pointerEvent.pointerId !== event.pointerId) return
      setManualFrame(createSourceLensResizedFrame({
        corner,
        startFrame,
        deltaX: pointerEvent.clientX - startX,
        deltaY: pointerEvent.clientY - startY,
        bounds,
        nonEditorHeightPx: nonEditorHeight
      }))
    }
    const finishResize = (pointerEvent: PointerEvent): void => {
      if (pointerEvent.pointerId !== event.pointerId) return
      resizeTarget.removeEventListener('pointermove', handlePointerMove)
      resizeTarget.removeEventListener('pointerup', finishResize)
      resizeTarget.removeEventListener('pointercancel', finishResize)
      if (resizeTarget.hasPointerCapture(event.pointerId)) {
        resizeTarget.releasePointerCapture(event.pointerId)
      }
    }

    resizeTarget.addEventListener('pointermove', handlePointerMove)
    resizeTarget.addEventListener('pointerup', finishResize)
    resizeTarget.addEventListener('pointercancel', finishResize)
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

  useEffect(() => {
    if (!pendingFinish) {
      return
    }

    const dismissOnRepeatedOutsidePointerDown = (event: PointerEvent): void => {
      const sourceLens = sourceLensRef.current
      if (
        !sourceLens ||
        (event.target instanceof Node && sourceLens.contains(event.target)) ||
        isSourceLensOwnedFocusTarget(event.target)
      ) {
        return
      }

      onDismiss()
    }
    window.addEventListener('pointerdown', dismissOnRepeatedOutsidePointerDown, true)
    return () => {
      window.removeEventListener('pointerdown', dismissOnRepeatedOutsidePointerDown, true)
    }
  }, [onDismiss, pendingFinish])

  return (
    <form
      className="sourceLens"
      data-testid="source-lens"
      data-source-lens-measured={isSourceLensMeasured ? 'true' : 'false'}
      data-source-lens-horizontal={anchor.horizontalPlacement}
      data-source-lens-owned-tool-active={hasOwnedToolFocus ? 'true' : undefined}
      data-source-lens-pending-finish={pendingFinish ? 'true' : undefined}
      data-source-lens-planning-failed={planningFailed ? 'true' : undefined}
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
        heightPx={manualFrame?.editorHeightPx}
        initialSelection={initialSelection}
        initialHistoryValue={initialHistoryValue}
        initialHistorySelection={initialHistorySelection}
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
      {(['north-west', 'north-east', 'south-west', 'south-east'] as const).map(
        (corner) => (
          <button
            aria-label={t('sourceLens.resize')}
            className="sourceLensResizeHandle"
            data-source-lens-resize-corner={corner}
            key={corner}
            tabIndex={-1}
            type="button"
            onPointerDown={(event) => startResize(corner, event)}
          />
        )
      )}
      {planningFailed ? (
        <div className="sourceLensIssue" role="status" aria-live="polite">
          {t('sourceLens.planFailed')}
        </div>
      ) : null}
      <div className="sourceLensActions" ref={sourceLensActionsRef}>
        <button
          className="sourceLensAction sourceLensActionCommit"
          data-testid="source-lens-commit"
          disabled={!canCommit}
          type="submit"
          title={t('sourceLens.commit')}
          aria-label={t('sourceLens.commit')}
        >
          <span className="sourceLensActionIcon" aria-hidden="true">
            {'✓'}
          </span>
        </button>
        <button
          className="sourceLensAction sourceLensActionCancel"
          data-testid="source-lens-cancel"
          type="button"
          title={t('sourceLens.cancel')}
          aria-label={t('sourceLens.cancel')}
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
