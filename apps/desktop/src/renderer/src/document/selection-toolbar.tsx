import {
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconBold,
  IconBraces,
  IconCheck,
  IconCode,
  IconHighlight,
  IconItalic,
  IconPalette,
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
  type ChangeEvent,
  type CSSProperties,
  type JSX,
  type KeyboardEvent,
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
import { createDocumentSelectionActionModel } from './selection-action-model'
import { DocumentSelectionOverflowMenu } from './selection-overflow-menu'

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
  onTextColor,
  onBlockCommand,
  canShrinkSelection,
  onExpandSelection,
  onShrinkSelection,
  onOpenSourceLens,
  onOpenTableEditor,
  onOpenMermaidEditor,
  onCopy,
  onCut,
  onShowInNodes,
  onInsertBelow,
  onDeleteBlock
}: {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  selectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  pageSize: { width: number; height: number }
  selectedVisualStructure: SelectedVisualStructure | null
  context: DocumentContext | null
  onFormat: (command: SelectionFormatCommand) => void
  onTextColor?: (color: string) => void
  onBlockCommand: (command: SourceCommandKind) => void
  canShrinkSelection: boolean
  onExpandSelection: () => void
  onShrinkSelection: () => void
  onOpenSourceLens: () => void
  onOpenTableEditor: () => void
  onOpenMermaidEditor: () => void
  onCopy?: () => void
  onCut?: () => void
  onShowInNodes?: () => void
  onInsertBelow?: () => void
  onDeleteBlock?: () => void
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
  const actionModel = createDocumentSelectionActionModel({
    context,
    selectedVisualStructure,
    hasTextColorAction: Boolean(onTextColor)
  })
  const showContextBadge = Boolean(
    context &&
    !actionModel.showBlockType &&
    !actionModel.visualTool
  )
  const showFormatting = actionModel.formatCommands.length > 0
  const isListContext = context?.kind === 'bulletList' || context?.kind === 'numberedList'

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
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
        event.stopPropagation()
      }}
      onClick={(event) => event.stopPropagation()}
    >
      {actionModel.showBlockType ? (
        <DocumentBlockTypeControl
          context={context}
          onCommand={onBlockCommand}
          onPointerDown={retainSelection}
        />
      ) : showContextBadge && context ? (
        <DocumentSelectionContextBadge context={context} />
      ) : null}
      {actionModel.showBlockType || showContextBadge ? <ToolbarDivider /> : null}
      {actionModel.visualTool === 'table' && selectedVisualStructure?.wholeSelection ? (
        <ToolbarButton action="editTable" label={t('menu.visualTable')} onPointerDown={retainSelection} onClick={onOpenTableEditor}>
          <IconTable size={15} stroke={1.7} />
        </ToolbarButton>
      ) : actionModel.visualTool === 'mermaid' ? (
        <ToolbarButton action="editMermaid" label={t('menu.mermaidDiagram')} onPointerDown={retainSelection} onClick={onOpenMermaidEditor}>
          <IconSitemap size={15} stroke={1.7} />
        </ToolbarButton>
      ) : showFormatting ? (
        <>
          {actionModel.formatCommands.map((command) => (
            <SelectionFormatButton
              key={command}
              command={command}
              active={isSelectionFormatActive(context, command)}
              onPointerDown={retainSelection}
              onClick={() => onFormat(command)}
            />
          ))}
          {actionModel.showTextColor ? (
            <DocumentTextColorControl
              contextKey={selectionBoxesKey}
              onTextColor={(color) => onTextColor?.(color)}
              onPointerDown={retainSelection}
            />
          ) : null}
          {actionModel.visualTool === 'table' ? (
            <>
              <ToolbarDivider />
              <ToolbarButton action="editTable" label={t('menu.visualTable')} onPointerDown={retainSelection} onClick={onOpenTableEditor}>
                <IconTable size={15} stroke={1.7} />
              </ToolbarButton>
            </>
          ) : null}
        </>
      ) : null}
      {actionModel.visualTool || showFormatting ? <ToolbarDivider /> : null}
      <ToolbarButton action="shrinkSelection" disabled={!canShrinkSelection} label={t('selection.shrink')} onPointerDown={retainSelection} onClick={onShrinkSelection}>
        <IconArrowsMinimize size={15} stroke={1.7} />
      </ToolbarButton>
      <ToolbarButton action="expandSelection" label={t('selection.expand')} onPointerDown={retainSelection} onClick={onExpandSelection}>
        <IconArrowsMaximize size={15} stroke={1.7} />
      </ToolbarButton>
      <ToolbarDivider />
      <ToolbarButton action="editSource" testId="source-lens-button" label={t('selection.editSource')} onPointerDown={retainSelection} onClick={onOpenSourceLens}>
        <IconBraces size={15} stroke={1.7} />
      </ToolbarButton>
      <DocumentSelectionOverflowMenu
        selectionKey={selectionBoxesKey}
        onCopy={onCopy}
        onCut={onCut}
        onIndent={isListContext ? () => onBlockCommand('indentList') : undefined}
        onOutdent={isListContext ? () => onBlockCommand('outdentList') : undefined}
        onShowInNodes={onShowInNodes}
        onInsertBelow={onInsertBelow}
        onDeleteBlock={onDeleteBlock}
        onPointerDown={retainSelection}
      />
    </div>
  )
}

function SelectionFormatButton({
  command,
  active,
  onPointerDown,
  onClick
}: {
  command: SelectionFormatCommand
  active: boolean
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
  onClick: () => void
}): JSX.Element {
  const { t } = useI18n()
  const details = {
    toggleStrong: {
      label: t('menu.strongEmphasis'),
      icon: <IconBold size={15} stroke={1.9} />
    },
    toggleEmphasis: {
      label: t('menu.emphasis'),
      icon: <IconItalic size={15} stroke={1.9} />
    },
    toggleUnderline: {
      label: t('menu.underline'),
      icon: <IconUnderline size={15} stroke={1.9} />
    },
    toggleRaw: {
      label: t('menu.rawText'),
      icon: <IconCode size={15} stroke={1.8} />
    },
    toggleStrikethrough: {
      label: t('menu.strikethrough'),
      icon: <IconStrikethrough size={15} stroke={1.8} />
    },
    toggleHighlight: {
      label: t('menu.highlight'),
      icon: <IconHighlight size={15} stroke={1.8} />
    }
  } satisfies Record<SelectionFormatCommand, { label: string; icon: JSX.Element }>
  return (
    <ToolbarButton
      action={command}
      active={active}
      label={details[command].label}
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      {details[command].icon}
    </ToolbarButton>
  )
}

function isSelectionFormatActive(
  context: DocumentContext | null,
  command: SelectionFormatCommand
): boolean {
  if (command === 'toggleStrong') return Boolean(context?.styles.includes('strong'))
  if (command === 'toggleEmphasis') return Boolean(context?.styles.includes('emphasis'))
  if (command === 'toggleRaw') return Boolean(context?.styles.includes('raw'))
  return false
}

function DocumentSelectionContextBadge({
  context
}: {
  context: DocumentContext
}): JSX.Element {
  const { t } = useI18n()
  const label = context.kind === 'raw'
    ? t('menu.rawText')
    : context.kind === 'math'
      ? t('menu.math')
      : t('selection.mixedContent')
  return (
    <span
      className="documentSelectionContextBadge"
      data-context-kind={context.kind}
      title={label}
      aria-label={label}
    >
      {blockStatus(context.kind, context.headingLevel)}
    </span>
  )
}

function ToolbarDivider(): JSX.Element {
  return <span className="documentSelectionToolbarDivider" aria-hidden="true" />
}

const TEXT_COLOR_SWATCHES = [
  '#24292f',
  '#6e7781',
  '#cf222e',
  '#bc4c00',
  '#1a7f37',
  '#0969da',
  '#8250df',
  '#bf3989'
] as const

interface TextColorInputs {
  hex: string
  red: string
  green: string
  blue: string
  source: 'hex' | 'rgb'
}

interface HsvColor {
  hue: number
  saturation: number
  value: number
}

function DocumentTextColorControl({
  contextKey,
  onTextColor,
  onPointerDown
}: {
  contextKey: string
  onTextColor: (color: string) => void
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
}): JSX.Element {
  const { t } = useI18n()
  const controlRef = useRef<HTMLSpanElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const [isPaletteOpen, setIsPaletteOpen] = useState(false)
  const [hsv, setHsv] = useState<HsvColor>({ hue: 212, saturation: 96, value: 85 })
  const [inputs, setInputs] = useState<TextColorInputs>({
    hex: '#0969da',
    red: '9',
    green: '105',
    blue: '218',
    source: 'hex'
  })

  useEffect(() => {
    setIsOpen(false)
    setIsPaletteOpen(false)
    setInvalid(false)
  }, [contextKey])

  useEffect(() => {
    if (!isOpen) return
    const close = (): void => {
      setIsOpen(false)
      setIsPaletteOpen(false)
      setInvalid(false)
    }
    const closeOutside = (event: globalThis.PointerEvent): void => {
      if (event.target instanceof Node && controlRef.current?.contains(event.target)) return
      close()
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      close()
    }
    window.addEventListener('pointerdown', closeOutside, true)
    window.addEventListener('keydown', closeOnEscape, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('keydown', closeOnEscape, true)
      window.removeEventListener('blur', close)
    }
  }, [isOpen])

  const applyColor = (color: string): void => {
    const normalized = normalizeTextColorInput(color)
    if (!normalized) {
      setInvalid(true)
      return
    }
    const rgb = textColorHexToRgb(normalized)
    setHsv(textColorHexToHsv(normalized))
    setInputs({
      hex: normalized,
      red: String(rgb.red),
      green: String(rgb.green),
      blue: String(rgb.blue),
      source: 'hex'
    })
    setInvalid(false)
    setIsOpen(false)
    setIsPaletteOpen(false)
    onTextColor(normalized)
  }
  const applyInputs = (): void => {
    if (inputs.source === 'hex') {
      applyColor(inputs.hex)
      return
    }
    const color = textColorRgbToHex(inputs)
    if (!color) {
      setInvalid(true)
      return
    }
    applyColor(color)
  }
  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    event.stopPropagation()
    if (event.key === 'Enter') {
      event.preventDefault()
      applyInputs()
    }
  }
  const handleHexChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const hex = event.currentTarget.value
    const normalized = normalizeTextColorInput(hex)
    setInvalid(false)
    setInputs((current) => {
      if (!normalized) return { ...current, hex, source: 'hex' }
      const rgb = textColorHexToRgb(normalized)
      setHsv(textColorHexToHsv(normalized))
      return {
        hex,
        red: String(rgb.red),
        green: String(rgb.green),
        blue: String(rgb.blue),
        source: 'hex'
      }
    })
  }
  const handleRgbChange = (
    channel: 'red' | 'green' | 'blue',
    event: ChangeEvent<HTMLInputElement>
  ): void => {
    const value = event.currentTarget.value
    setInvalid(false)
    setInputs((current) => {
      const next = { ...current, [channel]: value, source: 'rgb' as const }
      const hex = textColorRgbToHex(next)
      if (hex) setHsv(textColorHexToHsv(hex))
      return hex ? { ...next, hex } : next
    })
  }
  const updatePaletteColor = (next: HsvColor): void => {
    const hex = textColorHsvToHex(next)
    const rgb = textColorHexToRgb(hex)
    setHsv(next)
    setInvalid(false)
    setInputs({
      hex,
      red: rgb.red,
      green: rgb.green,
      blue: rgb.blue,
      source: 'hex'
    })
  }
  const updatePalettePoint = (event: PointerEvent<HTMLSpanElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    updatePaletteColor({
      ...hsv,
      saturation: clampColorPercent(((event.clientX - rect.left) / rect.width) * 100),
      value: clampColorPercent((1 - ((event.clientY - rect.top) / rect.height)) * 100)
    })
  }

  return (
    <span className="documentTextColorControl" ref={controlRef}>
      <ToolbarButton
        action="setTextColor"
        active={isOpen}
        label={t('selection.textColor')}
        onPointerDown={onPointerDown}
        onClick={() => {
          setInvalid(false)
          setIsPaletteOpen(false)
          setIsOpen((current) => !current)
        }}
      >
        <IconPalette size={15} stroke={1.8} />
      </ToolbarButton>
      {isOpen ? (
        <span
          aria-label={t('selection.textColor')}
          className="documentTextColorPopover"
          data-document-interactive="true"
          role="dialog"
        >
          <span className="documentTextColorSwatches">
            {TEXT_COLOR_SWATCHES.map((color) => (
              <button
                aria-label={color}
                key={color}
                style={{ '--text-color-swatch': color } as CSSProperties}
                type="button"
                onPointerDown={onPointerDown}
                onClick={() => applyColor(color)}
              />
            ))}
          </span>
          {isPaletteOpen ? (
            <span className="documentTextColorPalette">
              <span
                aria-label={t('selection.colorPalette')}
                aria-valuetext={inputs.hex}
                className="documentTextColorPaletteField"
                role="slider"
                style={{ '--text-color-hue': hsv.hue } as CSSProperties}
                tabIndex={0}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId)
                  updatePalettePoint(event)
                }}
                onPointerMove={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    updatePalettePoint(event)
                  }
                }}
              >
                <span
                  className="documentTextColorPaletteMarker"
                  style={{
                    left: `${hsv.saturation}%`,
                    top: `${100 - hsv.value}%`
                  }}
                />
              </span>
              <input
                aria-label={t('selection.hue')}
                className="documentTextColorHueInput"
                max="359"
                min="0"
                type="range"
                value={hsv.hue}
                onChange={(event) => updatePaletteColor({
                  ...hsv,
                  hue: Number(event.currentTarget.value)
                })}
                onKeyDown={(event) => event.stopPropagation()}
              />
            </span>
          ) : null}
          <span className="documentTextColorHexRow">
            <button
              aria-label={t('selection.colorPalette')}
              aria-pressed={isPaletteOpen}
              className="documentTextColorPaletteButton"
              type="button"
              onPointerDown={onPointerDown}
              onClick={() => setIsPaletteOpen((current) => !current)}
            >
              <IconPalette size={14} stroke={1.8} />
            </button>
            <input
              aria-invalid={invalid && inputs.source === 'hex'}
              aria-label={t('selection.hexColor')}
              className="documentTextColorHexInput"
              maxLength={7}
              placeholder="#0969DA"
              spellCheck={false}
              value={inputs.hex}
              onChange={handleHexChange}
              onKeyDown={handleInputKeyDown}
            />
            <button
              aria-label={t('selection.applyColor')}
              className="documentTextColorApplyButton"
              type="button"
              onPointerDown={onPointerDown}
              onClick={applyInputs}
            >
              <IconCheck size={14} stroke={2} />
            </button>
          </span>
          <span className="documentTextColorRgbRow">
            {(['red', 'green', 'blue'] as const).map((channel) => (
              <label key={channel}>
                <span>{channel[0].toUpperCase()}</span>
                <input
                  aria-invalid={invalid && inputs.source === 'rgb'}
                  aria-label={t(`selection.${channel}`)}
                  inputMode="numeric"
                  maxLength={3}
                  value={inputs[channel]}
                  onChange={(event) => handleRgbChange(channel, event)}
                  onKeyDown={handleInputKeyDown}
                />
              </label>
            ))}
          </span>
        </span>
      ) : null}
    </span>
  )
}

function normalizeTextColorInput(value: string): string | null {
  const trimmed = value.trim()
  const hex = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed
  if (hex.length !== 6 || !Array.from(hex).every(isHexDigit)) return null
  return `#${hex.toLowerCase()}`
}

function isHexDigit(value: string): boolean {
  const code = value.charCodeAt(0)
  return (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 70) ||
    (code >= 97 && code <= 102)
}

function textColorHexToRgb(color: string): Pick<TextColorInputs, 'red' | 'green' | 'blue'> {
  return {
    red: parseInt(color.slice(1, 3), 16).toString(),
    green: parseInt(color.slice(3, 5), 16).toString(),
    blue: parseInt(color.slice(5, 7), 16).toString()
  }
}

function textColorHexToHsv(color: string): HsvColor {
  const rgb = textColorHexToRgb(color)
  const red = Number(rgb.red) / 255
  const green = Number(rgb.green) / 255
  const blue = Number(rgb.blue) / 255
  const maximum = Math.max(red, green, blue)
  const minimum = Math.min(red, green, blue)
  const delta = maximum - minimum
  let hue = 0
  if (delta > 0) {
    if (maximum === red) hue = 60 * (((green - blue) / delta) % 6)
    else if (maximum === green) hue = 60 * (((blue - red) / delta) + 2)
    else hue = 60 * (((red - green) / delta) + 4)
  }
  if (hue < 0) hue += 360
  return {
    hue: Math.round(hue),
    saturation: maximum === 0 ? 0 : (delta / maximum) * 100,
    value: maximum * 100
  }
}

function textColorHsvToHex(color: HsvColor): string {
  const chroma = (color.value / 100) * (color.saturation / 100)
  const section = color.hue / 60
  const intermediate = chroma * (1 - Math.abs((section % 2) - 1))
  const [red, green, blue] = section < 1 ? [chroma, intermediate, 0]
    : section < 2 ? [intermediate, chroma, 0]
      : section < 3 ? [0, chroma, intermediate]
        : section < 4 ? [0, intermediate, chroma]
          : section < 5 ? [intermediate, 0, chroma]
            : [chroma, 0, intermediate]
  const match = (color.value / 100) - chroma
  return `#${[red, green, blue]
    .map((channel) => Math.round((channel + match) * 255).toString(16).padStart(2, '0'))
    .join('')}`
}

function clampColorPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

function textColorRgbToHex(
  color: Pick<TextColorInputs, 'red' | 'green' | 'blue'>
): string | null {
  const channels = [color.red, color.green, color.blue].map(parseTextColorChannel)
  if (channels.some((channel) => channel === null)) return null
  return `#${channels.map((channel) => channel!.toString(16).padStart(2, '0')).join('')}`
}

function parseTextColorChannel(value: string): number | null {
  if (!value || !Array.from(value).every((character) => character >= '0' && character <= '9')) {
    return null
  }
  const channel = Number(value)
  return Number.isInteger(channel) && channel >= 0 && channel <= 255 ? channel : null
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
  disabled,
  testId,
  label,
  children,
  onPointerDown,
  onClick
}: {
  action: SelectionFormatCommand | 'setTextColor' | 'editTable' | 'editMermaid' |
    'shrinkSelection' | 'expandSelection' | 'editSource'
  active?: boolean
  disabled?: boolean
  testId?: string
  label: string
  children: JSX.Element
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      disabled={disabled}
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
