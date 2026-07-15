import {
  IconBold,
  IconBraces,
  IconCode,
  IconItalic,
  IconSitemap,
  IconTable,
  IconUnderline
} from '@tabler/icons-react'
import type { JSX, PointerEvent } from 'react'

import type { FormatCommand } from '../../../shared/editor-commands'
import { createSourceLensOverlayAnchor, type EditorState } from '../editor/state'
import { useI18n } from '../app/locale'

export type SelectionFormatCommand = Extract<
  FormatCommand,
  'toggleStrong' | 'toggleEmphasis' | 'toggleUnderline' | 'toggleRaw'
>

export function DocumentSelectionToolbar({
  anchorBox,
  pageSize,
  selectedVisualStructure,
  onFormat,
  onOpenSourceLens,
  onOpenTableEditor,
  onOpenMermaidEditor
}: {
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  pageSize: { width: number; height: number }
  selectedVisualStructure: 'table' | 'mermaid' | null
  onFormat: (command: SelectionFormatCommand) => void
  onOpenSourceLens: () => void
  onOpenTableEditor: () => void
  onOpenMermaidEditor: () => void
}): JSX.Element {
  const { t } = useI18n()
  const anchor = createSourceLensOverlayAnchor({ box: anchorBox, pageSize })
  const retainSelection = (event: PointerEvent<HTMLButtonElement>): void => {
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div
      className="documentSelectionToolbar"
      data-testid="document-selection-toolbar"
      data-source-lens-horizontal={anchor.horizontalPlacement}
      data-source-lens-vertical={anchor.verticalPlacement}
      role="toolbar"
      aria-label={t('selection.toolbar')}
      style={{ left: `${anchor.leftPercent}%`, top: `${anchor.topPercent}%` }}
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
