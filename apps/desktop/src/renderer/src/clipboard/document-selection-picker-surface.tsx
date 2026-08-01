import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type ReactNode
} from 'react'

import type { EditorState } from '../editor/state'
import {
  createSourceLensEditorLayout,
  SOURCE_LENS_DOCUMENT_GAP_PX,
  SOURCE_LENS_DOCUMENT_MARGIN_PX
} from '../source-lens/layout'

export function DocumentSelectionPickerSurface({
  className,
  testId,
  label,
  anchorBox,
  pageSize,
  onDismiss,
  children
}: {
  className: string
  testId: string
  label: string
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  pageSize: { width: number; height: number }
  onDismiss(): void
  children: ReactNode
}): JSX.Element {
  const pickerRef = useRef<HTMLDivElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const ownerDocumentSurfaceRef = useRef<HTMLElement | null>(null)
  const restoreFocusAfterDismissRef = useRef(false)
  const [position, setPosition] = useState<{
    left: number
    top: number
    verticalPlacement: 'above' | 'below'
  } | null>(null)

  const restoreFocus = useCallback((): void => {
    const returnFocus = returnFocusRef.current
    if (
      returnFocus &&
      returnFocus !== document.body &&
      returnFocus.isConnected
    ) {
      returnFocus.focus({ preventScroll: true })
      return
    }
    ownerDocumentSurfaceRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (
      returnFocusRef.current === null &&
      document.activeElement instanceof HTMLElement
    ) {
      returnFocusRef.current = document.activeElement
    }
    ownerDocumentSurfaceRef.current =
      pickerRef.current?.closest<HTMLElement>('.documentSurface') ?? null
    const isInsidePicker = (target: EventTarget | null): boolean =>
      target instanceof Node && Boolean(pickerRef.current?.contains(target))
    const handlePointerDown = (event: PointerEvent): void => {
      if (!isInsidePicker(event.target)) onDismiss()
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        restoreFocusAfterDismissRef.current = true
        onDismiss()
        restoreFocus()
        return
      }
      if (isInsidePicker(event.target)) return
      if (
        event.key === 'Tab' &&
        event.target instanceof Element &&
        event.target.closest('.documentSurface')
      ) {
        const buttons = Array.from(
          pickerRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []
        )
        const target = event.shiftKey ? buttons.at(-1) : buttons[0]
        if (target) {
          event.preventDefault()
          event.stopPropagation()
          target.focus({ preventScroll: true })
          return
        }
      }
      onDismiss()
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      const shouldRestoreFocus = Boolean(
        restoreFocusAfterDismissRef.current ||
        (document.activeElement && pickerRef.current?.contains(document.activeElement))
      )
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('keydown', handleKeyDown, true)
      if (shouldRestoreFocus) restoreFocus()
    }
  }, [onDismiss, restoreFocus])

  useLayoutEffect(() => {
    const picker = pickerRef.current
    const pageElement = picker?.parentElement
    if (!picker || !pageElement) return

    const measure = (): void => {
      const pickerRect = picker.getBoundingClientRect()
      const pageRect = pageElement.getBoundingClientRect()
      const documentSurfaceRect =
        pageElement.closest('.documentSurface')?.getBoundingClientRect() ?? pageRect
      const layout = createSourceLensEditorLayout({
        pageRect: { width: pageRect.width, height: pageRect.height },
        documentViewportRect: {
          x: documentSurfaceRect.left - pageRect.left,
          y: documentSurfaceRect.top - pageRect.top,
          width: documentSurfaceRect.width,
          height: documentSurfaceRect.height
        },
        pageSize,
        anchorBox,
        lensSize: { width: pickerRect.width, height: pickerRect.height },
        marginPx: SOURCE_LENS_DOCUMENT_MARGIN_PX,
        gapPx: SOURCE_LENS_DOCUMENT_GAP_PX
      })
      setPosition((current) =>
        current?.left === layout.leftPx &&
        current.top === layout.topPx &&
        current.verticalPlacement === layout.verticalPlacement
          ? current
          : {
              left: layout.leftPx,
              top: layout.topPx,
              verticalPlacement: layout.verticalPlacement
            }
      )
    }

    measure()
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(measure)
    observer?.observe(picker)
    observer?.observe(pageElement)
    const documentSurface = pageElement.closest('.documentSurface')
    if (documentSurface instanceof Element) observer?.observe(documentSurface)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [
    anchorBox.height,
    anchorBox.width,
    anchorBox.x,
    anchorBox.y,
    pageSize.height,
    pageSize.width
  ])

  const style: CSSProperties = position
    ? { left: `${position.left}px`, top: `${position.top}px` }
    : { left: 0, top: 0, opacity: 0, pointerEvents: 'none' }

  return (
    <div
      className={`documentSelectionPicker ${className}`}
      data-document-picker-vertical={position?.verticalPlacement}
      data-testid={testId}
      role="toolbar"
      aria-label={label}
      ref={pickerRef}
      style={style}
      onPointerDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onClickCapture={() => {
        restoreFocusAfterDismissRef.current = true
      }}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          restoreFocusAfterDismissRef.current = true
          onDismiss()
          restoreFocus()
          return
        }
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        const buttons = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
        )
        if (buttons.length === 0) return
        const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const nextIndex = event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? buttons.length - 1
            : event.key === 'ArrowLeft'
              ? (currentIndex - 1 + buttons.length) % buttons.length
              : (currentIndex + 1) % buttons.length
        event.preventDefault()
        event.stopPropagation()
        buttons[nextIndex]?.focus({ preventScroll: true })
      }}
    >
      {children}
    </div>
  )
}
