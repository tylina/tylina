import {
  IconBold,
  IconBraces,
  IconCode,
  IconItalic,
  IconSitemap,
  IconTable,
  IconUnderline
} from '@tabler/icons-react'
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type PointerEvent
} from 'react'

import type { FormatCommand } from '../../../shared/editor-commands'
import { createSourceLensOverlayAnchor, type EditorState } from '../editor/state'
import { useI18n } from '../app/locale'
import {
  createSourceLensEditorLayout,
  SOURCE_LENS_DOCUMENT_GAP_PX,
  SOURCE_LENS_DOCUMENT_MARGIN_PX
} from '../source-lens/layout'

export type SelectionFormatCommand = Extract<
  FormatCommand,
  'toggleStrong' | 'toggleEmphasis' | 'toggleUnderline' | 'toggleRaw'
>

export function DocumentSelectionToolbar({
  anchorBox,
  selectionBoxes,
  pageSize,
  selectedVisualStructure,
  onFormat,
  onOpenSourceLens,
  onOpenTableEditor,
  onOpenMermaidEditor
}: {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  pageSize: { width: number; height: number }
  selectedVisualStructure: 'table' | 'mermaid' | null
  onFormat: (command: SelectionFormatCommand) => void
  onOpenSourceLens: () => void
  onOpenTableEditor: () => void
  onOpenMermaidEditor: () => void
}): JSX.Element {
  const { t } = useI18n()
  const toolbarRef = useRef<HTMLDivElement>(null)
  const anchor = createSourceLensOverlayAnchor({ box: anchorBox, pageSize })
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const selectionBoxesKey = selectionBoxes
    .map((box) => `${box.pageIndex}:${box.x}:${box.y}:${box.width}:${box.height}`)
    .join('|')
  const retainSelection = (event: PointerEvent<HTMLButtonElement>): void => {
    event.preventDefault()
    event.stopPropagation()
  }

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current
    const pageElement = toolbar?.parentElement
    if (!toolbar || !pageElement) return

    const measure = (): void => {
      const pageRect = pageElement.getBoundingClientRect()
      const toolbarRect = toolbar.getBoundingClientRect()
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
        avoidanceBoxes: selectionBoxes,
        lensSize: { width: toolbarRect.width, height: toolbarRect.height },
        marginPx: SOURCE_LENS_DOCUMENT_MARGIN_PX,
        gapPx: SOURCE_LENS_DOCUMENT_GAP_PX
      })
      setPosition((current) =>
        current?.left === layout.leftPx && current.top === layout.topPx
          ? current
          : { left: layout.leftPx, top: layout.topPx }
      )
    }

    measure()
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(measure)
    observer?.observe(toolbar)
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
    pageSize.width,
    selectionBoxesKey,
    selectedVisualStructure
  ])

  const style: CSSProperties = position
    ? { left: `${position.left}px`, top: `${position.top}px` }
    : { left: 0, top: 0, opacity: 0, pointerEvents: 'none' }

  return (
    <div
      className="documentSelectionToolbar"
      data-testid="document-selection-toolbar"
      data-source-lens-horizontal={anchor.horizontalPlacement}
      data-source-lens-vertical={anchor.verticalPlacement}
      ref={toolbarRef}
      role="toolbar"
      aria-label={t('selection.toolbar')}
      style={style}
      onPointerDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onClick={(event) => event.stopPropagation()}
    >
      {selectedVisualStructure === 'table' ? (
        <ToolbarButton action="editTable" label={t('menu.visualTable')} onPointerDown={retainSelection} onClick={onOpenTableEditor}>
          <IconTable size={15} stroke={1.7} />
        </ToolbarButton>
      ) : selectedVisualStructure === 'mermaid' ? (
        <ToolbarButton action="editMermaid" label={t('menu.mermaidDiagram')} onPointerDown={retainSelection} onClick={onOpenMermaidEditor}>
          <IconSitemap size={15} stroke={1.7} />
        </ToolbarButton>
      ) : (
        <>
          <ToolbarButton action="toggleStrong" label={t('menu.strongEmphasis')} onPointerDown={retainSelection} onClick={() => onFormat('toggleStrong')}>
            <IconBold size={15} stroke={1.9} />
          </ToolbarButton>
          <ToolbarButton action="toggleEmphasis" label={t('menu.emphasis')} onPointerDown={retainSelection} onClick={() => onFormat('toggleEmphasis')}>
            <IconItalic size={15} stroke={1.9} />
          </ToolbarButton>
          <ToolbarButton action="toggleUnderline" label={t('menu.underline')} onPointerDown={retainSelection} onClick={() => onFormat('toggleUnderline')}>
            <IconUnderline size={15} stroke={1.9} />
          </ToolbarButton>
          <ToolbarButton action="toggleRaw" label={t('menu.rawText')} onPointerDown={retainSelection} onClick={() => onFormat('toggleRaw')}>
            <IconCode size={15} stroke={1.8} />
          </ToolbarButton>
        </>
      )}
      <span className="documentSelectionToolbarDivider" aria-hidden="true" />
      <ToolbarButton action="editSource" testId="source-lens-button" label={t('selection.editSource')} onPointerDown={retainSelection} onClick={onOpenSourceLens}>
        <IconBraces size={15} stroke={1.7} />
      </ToolbarButton>
    </div>
  )
}

function ToolbarButton({
  action,
  testId,
  label,
  children,
  onPointerDown,
  onClick
}: {
  action: SelectionFormatCommand | 'editTable' | 'editMermaid' | 'editSource'
  testId?: string
  label: string
  children: JSX.Element
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      data-selection-action={action}
      data-testid={testId}
      title={label}
      aria-label={label}
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
