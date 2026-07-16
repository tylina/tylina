import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX
} from 'react'

import type { AppLocale } from '../../../shared/locale'
import type { EditorState } from '../editor/state'
import {
  createSourceLensEditorLayout,
  SOURCE_LENS_DOCUMENT_GAP_PX,
  SOURCE_LENS_DOCUMENT_MARGIN_PX
} from '../source-lens/layout'
import { ContentFormatIcon } from './content-format-icon'
import {
  CONTENT_INPUT_FORMATS,
  type ContentInputFormat,
  type ContentPasteSession
} from './content-import-model'

const FORMAT_LABELS: Record<AppLocale, Record<ContentInputFormat, string>> = {
  en: {
    plain: 'Plain text',
    markdown: 'Markdown',
    typst: 'Typst',
    html: 'HTML',
    tex: 'TeX'
  },
  'zh-CN': {
    plain: '纯文本',
    markdown: 'Markdown',
    typst: 'Typst',
    html: 'HTML',
    tex: 'TeX'
  }
}

const COPY: Record<AppLocale, {
  title: string
  unavailable: string
  switchTo: (format: string) => string
}> = {
  en: {
    title: 'Clipboard contents',
    unavailable: 'Conversion unavailable',
    switchTo: (format) => `Use ${format}`
  },
  'zh-CN': {
    title: '剪贴板内容',
    unavailable: '暂不支持转换',
    switchTo: (format) => `使用${format}`
  }
}

export function ContentImportPicker({
  session,
  anchorBox,
  pageSize,
  locale,
  onSelect,
  onDismiss
}: {
  session: ContentPasteSession
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  pageSize: { width: number; height: number }
  locale: AppLocale
  onSelect(format: ContentInputFormat): void
  onDismiss(): void
}): JSX.Element {
  const copy = COPY[locale]
  const labels = FORMAT_LABELS[locale]
  const pickerRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{
    left: number
    top: number
    verticalPlacement: 'above' | 'below'
  } | null>(null)

  useEffect(() => {
    const isInsidePicker = (target: EventTarget | null): boolean =>
      target instanceof Node && Boolean(pickerRef.current?.contains(target))
    const handlePointerDown = (event: PointerEvent): void => {
      if (!isInsidePicker(event.target)) onDismiss()
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!isInsidePicker(event.target)) onDismiss()
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [onDismiss])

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
      className="contentImportPicker"
      data-content-import-vertical={position?.verticalPlacement}
      data-testid="content-import-picker"
      role="toolbar"
      aria-label={copy.title}
      ref={pickerRef}
      style={style}
      onPointerDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="contentImportFormatTabs">
        {CONTENT_INPUT_FORMATS.map((format) => {
          const available = session.candidates[format] !== null
          const active = session.activeFormat === format
          const description = available ? copy.switchTo(labels[format]) : copy.unavailable
          return (
            <button
              type="button"
              key={format}
              className="contentImportFormatButton"
              data-active={active ? 'true' : undefined}
              disabled={!available}
              aria-pressed={active}
              aria-label={description}
              title={description}
              onClick={() => onSelect(format)}
            >
              <ContentFormatIcon format={format} size={14} stroke={1.65} />
            </button>
          )
        })}
      </div>
    </div>
  )
}
