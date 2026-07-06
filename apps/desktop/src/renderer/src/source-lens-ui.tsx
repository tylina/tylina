import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, JSX } from 'react'

import {
  createSourceLensOverlayAnchor,
  type DocumentArrowDirection,
  type EditorState
} from './editor-state'
import {
  applySourceLensTextInput,
  createSourceLensEnterKeyIntent,
  shouldFinishSourceLensOnBoundaryArrow,
  type SourceLensTextSelection
} from './source-lens'
import {
  createSourceLensEditorLayout,
  SOURCE_LENS_ACTION_GAP_PX,
  SOURCE_LENS_DOCUMENT_GAP_PX,
  SOURCE_LENS_DOCUMENT_MARGIN_PX,
  type SourceLensEditorLayout
} from './source-lens-layout'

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
  compileError,
  canCommit,
  onChange,
  onCommit,
  onCancel,
  onRequestFinish
}: {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  pageSize: { width: number; height: number }
  value: string
  initialSelection?: SourceLensTextSelection
  compileError: string | null
  canCommit: boolean
  onChange: (value: string) => void
  onCommit: () => void
  onCancel: () => void
  onRequestFinish: (direction?: DocumentArrowDirection) => void
}): JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const sourceLensRef = useRef<HTMLFormElement>(null)
  const sourceLensActionsRef = useRef<HTMLDivElement>(null)
  const pendingSelectionRef = useRef<SourceLensTextSelection | null>(null)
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
  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea || !isSourceLensMeasured) {
      return
    }

    textarea.focus({ preventScroll: true })
    if (initialSelection) {
      textarea.setSelectionRange(initialSelection.start, initialSelection.end)
      return
    }

    textarea.select()
  }, [initialSelection, isSourceLensMeasured])

  useEffect(() => {
    const selection = pendingSelectionRef.current
    const textarea = textareaRef.current
    if (!selection || !textarea) {
      return
    }

    pendingSelectionRef.current = null
    textarea.setSelectionRange(selection.start, selection.end)
  }, [value])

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
      <textarea
        className="sourceLensTextarea"
        data-testid="source-lens-textarea"
        ref={textareaRef}
        rows={sourceLensRowCount}
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          const sourceLensEnterIntent = createSourceLensEnterKeyIntent({
            key: event.key,
            altKey: event.altKey,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            shiftKey: event.shiftKey
          })
          if (event.key === 'Escape') {
            event.preventDefault()
            onCancel()
            return
          }

          if (
            (event.key === 'ArrowLeft' ||
              event.key === 'ArrowRight' ||
              event.key === 'ArrowUp' ||
              event.key === 'ArrowDown') &&
            shouldFinishSourceLensOnBoundaryArrow({
              value: event.currentTarget.value,
              selection: {
                start: event.currentTarget.selectionStart,
                end: event.currentTarget.selectionEnd
              },
              key: event.key
            })
          ) {
            event.preventDefault()
            onRequestFinish(createSourceLensBoundaryFinishDirection(event.key))
            return
          }

          if (event.key === 'Enter') {
            event.preventDefault()
          }

          if (sourceLensEnterIntent === 'insert-newline') {
            const nextInput = applySourceLensTextInput({
              value: event.currentTarget.value,
              selection: {
                start: event.currentTarget.selectionStart,
                end: event.currentTarget.selectionEnd
              },
              text: '\n'
            })
            pendingSelectionRef.current = nextInput.selection
            onChange(nextInput.value)
            return
          }

          if (sourceLensEnterIntent === 'commit') {
            if (canCommit) {
              onCommit()
            }
            return
          }
        }}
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

function createSourceLensBoundaryFinishDirection(
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
): DocumentArrowDirection {
  switch (key) {
    case 'ArrowLeft':
      return 'left'
    case 'ArrowRight':
      return 'right'
    case 'ArrowUp':
      return 'up'
    case 'ArrowDown':
      return 'down'
  }
}
