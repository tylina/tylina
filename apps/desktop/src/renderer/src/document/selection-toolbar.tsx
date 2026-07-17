import {
  IconBold,
  IconBraces,
  IconCode,
  IconHighlight,
  IconItalic,
  IconStrikethrough,
  IconSitemap,
  IconTable,
  IconUnderline
} from '@tabler/icons-react'
import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type PointerEvent
} from 'react'

import type { FormatCommand } from '../../../shared/editor-commands'
import type {
  DocumentContext,
  DocumentContextKind,
  SourceCommandKind
} from '@tylina/document-intelligence'
import { createSourceLensOverlayAnchor, type EditorState } from '../editor/state'
import { useI18n } from '../app/locale'
import {
  createSourceLensEditorLayout,
  SOURCE_LENS_DOCUMENT_GAP_PX,
  SOURCE_LENS_DOCUMENT_MARGIN_PX
} from '../source-lens/layout'

export type SelectionFormatCommand = Extract<
  FormatCommand,
  | 'toggleStrong'
  | 'toggleEmphasis'
  | 'toggleUnderline'
  | 'toggleRaw'
  | 'toggleHighlight'
  | 'toggleStrikethrough'
>

export interface SelectedVisualStructure {
  kind: 'table' | 'mermaid'
  wholeSelection: boolean
}

export function DocumentSelectionToolbar({
  anchorBox,
  selectionBoxes,
  pageSize,
  selectedVisualStructure,
  context,
  onFormat,
  onBlockCommand,
  onOpenSourceLens,
  onOpenTableEditor,
  onOpenMermaidEditor
}: {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  pageSize: { width: number; height: number }
  selectedVisualStructure: SelectedVisualStructure | null
  context: DocumentContext | null
  onFormat: (command: SelectionFormatCommand) => void
  onBlockCommand: (command: SourceCommandKind) => void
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
      <DocumentBlockTypeControl
        context={context}
        onCommand={onBlockCommand}
        onPointerDown={retainSelection}
      />
      <span className="documentSelectionToolbarDivider" aria-hidden="true" />
      {selectedVisualStructure?.kind === 'table' && selectedVisualStructure.wholeSelection ? (
        <ToolbarButton action="editTable" label={t('menu.visualTable')} onPointerDown={retainSelection} onClick={onOpenTableEditor}>
          <IconTable size={15} stroke={1.7} />
        </ToolbarButton>
      ) : selectedVisualStructure?.kind === 'mermaid' ? (
        <ToolbarButton action="editMermaid" label={t('menu.mermaidDiagram')} onPointerDown={retainSelection} onClick={onOpenMermaidEditor}>
          <IconSitemap size={15} stroke={1.7} />
        </ToolbarButton>
      ) : (
        <>
          <ToolbarButton action="toggleStrong" active={context?.styles.includes('strong')} label={t('menu.strongEmphasis')} onPointerDown={retainSelection} onClick={() => onFormat('toggleStrong')}>
            <IconBold size={15} stroke={1.9} />
          </ToolbarButton>
          <ToolbarButton action="toggleEmphasis" active={context?.styles.includes('emphasis')} label={t('menu.emphasis')} onPointerDown={retainSelection} onClick={() => onFormat('toggleEmphasis')}>
            <IconItalic size={15} stroke={1.9} />
          </ToolbarButton>
          <ToolbarButton action="toggleUnderline" label={t('menu.underline')} onPointerDown={retainSelection} onClick={() => onFormat('toggleUnderline')}>
            <IconUnderline size={15} stroke={1.9} />
          </ToolbarButton>
          <ToolbarButton action="toggleRaw" active={context?.styles.includes('raw')} label={t('menu.rawText')} onPointerDown={retainSelection} onClick={() => onFormat('toggleRaw')}>
            <IconCode size={15} stroke={1.8} />
          </ToolbarButton>
          <ToolbarButton action="toggleStrikethrough" label={t('menu.strikethrough')} onPointerDown={retainSelection} onClick={() => onFormat('toggleStrikethrough')}>
            <IconStrikethrough size={15} stroke={1.8} />
          </ToolbarButton>
          <ToolbarButton action="toggleHighlight" label={t('menu.highlight')} onPointerDown={retainSelection} onClick={() => onFormat('toggleHighlight')}>
            <IconHighlight size={15} stroke={1.8} />
          </ToolbarButton>
          {selectedVisualStructure?.kind === 'table' ? (
            <>
              <span className="documentSelectionToolbarDivider" aria-hidden="true" />
              <ToolbarButton action="editTable" label={t('menu.visualTable')} onPointerDown={retainSelection} onClick={onOpenTableEditor}>
                <IconTable size={15} stroke={1.7} />
              </ToolbarButton>
            </>
          ) : null}
        </>
      )}
      <span className="documentSelectionToolbarDivider" aria-hidden="true" />
      <ToolbarButton action="editSource" testId="source-lens-button" label={t('selection.editSource')} onPointerDown={retainSelection} onClick={onOpenSourceLens}>
        <IconBraces size={15} stroke={1.7} />
      </ToolbarButton>
    </div>
  )
}

export function DocumentBlockTypeControl({
  context,
  showDisclosure = true,
  onCommand,
  onPointerDown,
  onOpenChange,
  renderMenu
}: {
  context: DocumentContext | null
  showDisclosure?: boolean
  onCommand: (command: SourceCommandKind) => void
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
  onOpenChange?: (open: boolean) => void
  renderMenu?: (close: () => void) => JSX.Element
}): JSX.Element {
  const { t } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const controlRef = useRef<HTMLSpanElement>(null)
  const contextKey = context
    ? `${context.kind}:${context.headingLevel ?? 0}:${context.range.start.offset}:${context.range.end.offset}`
    : 'none'
  useEffect(() => {
    if (!isOpen) return
    setIsOpen(false)
    onOpenChange?.(false)
  }, [contextKey])
  useEffect(() => {
    if (!isOpen) return
    const close = (): void => {
      setIsOpen(false)
      onOpenChange?.(false)
    }
    const closeOutside = (event: globalThis.PointerEvent): void => {
      if (event.target instanceof Node && controlRef.current?.contains(event.target)) return
      close()
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('pointerdown', closeOutside, true)
    window.addEventListener('keydown', closeOnEscape, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('keydown', closeOnEscape, true)
      window.removeEventListener('blur', close)
    }
  }, [isOpen, onOpenChange])
  const status = blockStatus(context?.kind ?? null, context?.headingLevel)

  return (
    <span className="documentBlockTypeControl" ref={controlRef}>
      <button
        type="button"
        className="documentBlockTypeButton"
        data-context-kind={context?.kind ?? 'unknown'}
        aria-label={t('documentContext.blockType')}
        aria-expanded={isOpen}
        data-show-disclosure={showDisclosure ? 'true' : 'false'}
        title={t('documentContext.blockType')}
        onPointerDown={onPointerDown}
        onClick={() => {
          const nextOpen = !isOpen
          setIsOpen(nextOpen)
          onOpenChange?.(nextOpen)
        }}
      >
        <span>{status}</span>
        {showDisclosure ? (
          <span className="documentBlockTypeDisclosure" aria-hidden="true">⌄</span>
        ) : null}
      </button>
      {isOpen ? (
        renderMenu ? renderMenu(() => {
          setIsOpen(false)
          onOpenChange?.(false)
        }) : (
          <span className="documentBlockTypeMenu" role="menu">
            <DocumentBlockTypeGrid
              context={context}
              onCommand={(command) => {
                setIsOpen(false)
                onOpenChange?.(false)
                onCommand(command)
              }}
              onPointerDown={onPointerDown}
            />
          </span>
        )
      ) : null}
    </span>
  )
}

const BLOCK_TYPE_COMMANDS = [
  { command: 'setParagraph', status: 'T', label: 'documentContext.paragraph' },
  ...([1, 2, 3, 4, 5, 6] as const).map((level) => ({
    command: `setHeading${level}` as const,
    status: `H${level}`,
    label: `quickInsert.heading${level}` as const
  })),
  { command: 'setBulletList', status: '•', label: 'menu.bulletList' },
  { command: 'setNumberedList', status: '1.', label: 'menu.numberedList' },
  { command: 'setTermList', status: '/', label: 'menu.termList' }
] as const

export function DocumentBlockTypeGrid({
  context,
  onCommand,
  onPointerDown
}: {
  context: DocumentContext | null
  onCommand: (command: SourceCommandKind) => void
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <span className="documentBlockTypeGrid">
      {BLOCK_TYPE_COMMANDS.map((option) => (
        <BlockTypeMenuButton
          key={option.command}
          command={option.command}
          label={t(option.label)}
          status={option.status}
          active={isBlockCommandActive(context, option.command)}
          onPointerDown={onPointerDown}
          onClick={() => onCommand(option.command)}
        />
      ))}
    </span>
  )
}

function BlockTypeMenuButton({
  command,
  label,
  status,
  active,
  onPointerDown,
  onClick
}: {
  command: SourceCommandKind
  label: string
  status: string
  active: boolean
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={active}
      data-block-command={command}
      aria-label={label}
      data-tooltip={label}
      data-active={active ? 'true' : undefined}
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      <span>{status}</span>
      <strong>{label}</strong>
      {active ? <span className="documentBlockTypeCheck" aria-hidden="true">✓</span> : null}
    </button>
  )
}

function isBlockCommandActive(
  context: DocumentContext | null,
  command: SourceCommandKind
): boolean {
  if (!context) return false
  if (command === 'setParagraph') return context.kind === 'paragraph'
  if (command === 'setBulletList') return context.kind === 'bulletList'
  if (command === 'setNumberedList') return context.kind === 'numberedList'
  if (command === 'setTermList') return context.kind === 'termList'
  if (!command.startsWith('setHeading')) return false
  return context.kind === 'heading' && context.headingLevel === Number(command.slice(10))
}

function blockStatus(
  kind: DocumentContextKind | null,
  headingLevel: number | undefined
): string {
  if (kind === 'heading') return `H${headingLevel ?? 1}`
  if (kind === 'bulletList') return '•'
  if (kind === 'numberedList') return '1.'
  if (kind === 'termList') return '/'
  if (kind === 'raw') return '</>'
  if (kind === 'math') return '∑'
  if (kind === 'mixed') return '≡'
  return 'T'
}

function ToolbarButton({
  action,
  active,
  testId,
  label,
  children,
  onPointerDown,
  onClick
}: {
  action: SelectionFormatCommand | 'editTable' | 'editMermaid' | 'editSource'
  active?: boolean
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
      data-active={active ? 'true' : undefined}
      aria-pressed={active}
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
