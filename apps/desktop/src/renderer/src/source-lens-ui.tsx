import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, JSX } from 'react'

import {
  createSourceLensOverlayAnchor,
  type DocumentArrowDirection,
  type EditorState
} from './editor-state'
import {
  shouldAutoTriggerSourceLensSuggest,
  type SourceLensDraft,
  type SourceLensTextSelection
} from './source-lens'
import {
  createSourceLensEditorLayout,
  SOURCE_LENS_ACTION_GAP_PX,
  SOURCE_LENS_DOCUMENT_GAP_PX,
  SOURCE_LENS_DOCUMENT_MARGIN_PX,
  type SourceLensEditorLayout
} from './source-lens-layout'
import { SourceLensMonacoEditor } from './source-lens-monaco-editor-ui'
import type { SourceLensLanguageContext } from './source-lens-language-context'
import type { SourceEditorDiagnosticMarker } from './source-editor-language-service-bridge'
import type { SourceEditorLanguageServiceSession } from './source-editor-language-service-session'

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
  pageSize,
  value,
  initialSelection,
  triggerKind,
  compileError,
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
  pageSize: { width: number; height: number }
  value: string
  initialSelection?: SourceLensTextSelection
  triggerKind?: SourceLensDraft['triggerKind']
  compileError: string | null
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
  const [sourceLensLayout, setSourceLensLayout] =
    useState<SourceLensEditorLayout | null>(null)
  const sourceLensLines = value.split('\n')
  const sourceLensRowCount = Math.min(8, Math.max(1, sourceLensLines.length))
  const sourceLensLongestLineLength = Math.max(
    1,
    ...sourceLensLines.map((line) => line.length)
  )
  const sourceLensWidthCh = Math.min(58, Math.max(12, sourceLensLongestLineLength + 2))
  const sourceLensSize = sourceLensRowCount === 1 && !compileError ? 'inline' : 'block'
  const sourceLensStyle: CSSProperties & {
    '--source-lens-width-ch': string
    '--source-lens-max-width': string
  } = {
    left: sourceLensLayout ? `${sourceLensLayout.leftPx}px` : `${anchor.leftPercent}%`,
    top: sourceLensLayout ? `${sourceLensLayout.topPx}px` : `${anchor.topPercent}%`,
    opacity: sourceLensLayout ? undefined : 0,
    pointerEvents: sourceLensLayout ? undefined : 'none',
    '--source-lens-width-ch': `${sourceLensWidthCh}ch`,
    '--source-lens-max-width': sourceLensLayout
      ? `${sourceLensLayout.maxWidthPx}px`
      : `calc(100% - ${SOURCE_LENS_DOCUMENT_MARGIN_PX * 2}px)`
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
    pageSize.width,
    pageSize.height,
    value,
    sourceLensRowCount,
    sourceLensWidthCh,
    compileError
  ])

  const isSourceLensMeasured = sourceLensLayout !== null

  return (
    <form
      className="sourceLens"
      data-testid="source-lens"
      data-source-lens-horizontal={anchor.horizontalPlacement}
      data-source-lens-size={sourceLensSize}
      data-source-lens-vertical={
        sourceLensLayout?.verticalPlacement ?? anchor.verticalPlacement
      }
      ref={sourceLensRef}
      style={sourceLensStyle}
      onBlur={(event) => {
        const nextTarget = event.relatedTarget
        if (
          pointerDownInsideRef.current ||
          (nextTarget instanceof Node && event.currentTarget.contains(nextTarget))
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
        rowCount={sourceLensRowCount}
        initialSelection={initialSelection}
        shouldFocus={isSourceLensMeasured}
        autoTriggerSuggest={shouldAutoTriggerSourceLensSuggest(triggerKind)}
        languageContext={languageContext}
        isLanguageServiceDocumentSynced={isLanguageServiceDocumentSynced}
        languageServiceSession={languageServiceSession}
        diagnosticMarkers={diagnosticMarkers}
        canCommit={canCommit}
        onChange={onChange}
        onCommit={onCommit}
        onCancel={onCancel}
        onRequestFinish={onRequestFinish}
      />
      {compileError ? (
        <p className="sourceLensError" data-testid="source-lens-error">
          {compileError}
        </p>
      ) : null}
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
