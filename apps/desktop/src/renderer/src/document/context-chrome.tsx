import IconBraces from '@tabler/icons-react/dist/esm/icons/IconBraces.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconCopyPlus from '@tabler/icons-react/dist/esm/icons/IconCopyPlus.mjs'
import IconCut from '@tabler/icons-react/dist/esm/icons/IconCut.mjs'
import IconGripVertical from '@tabler/icons-react/dist/esm/icons/IconGripVertical.mjs'
import IconIndentDecrease from '@tabler/icons-react/dist/esm/icons/IconIndentDecrease.mjs'
import IconIndentIncrease from '@tabler/icons-react/dist/esm/icons/IconIndentIncrease.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import type { CSSProperties, JSX, PointerEvent } from 'react'
import type { SourceCommandKind } from '@tylina/document-intelligence'

import {
  createPageOverlayCaretBox,
  createPageOverlaySelectionBox,
  type EditorState
} from '../editor/state'
import type { DocumentContextChromeTarget } from './use-document-context-chrome'
import { DocumentBlockTypeControl } from './selection-toolbar'
import { DocumentBlockTypeGrid } from './selection-toolbar'
import { useI18n } from '../app/locale'
import type { QuickInsertInvocation } from '../quick-insert/model'

export type DocumentBlockContextAction =
  | 'editSource'
  | 'copy'
  | 'duplicateBelow'
  | 'cut'
  | 'delete'
  | 'insertBelow'

const DOCUMENT_BLOCK_CONTEXT_GAP = 10

export function DocumentBlockContextHandle({
  target,
  visible,
  pageSize,
  onCommand,
  onAction,
  onExpandedChange
}: {
  target: DocumentContextChromeTarget
  visible: boolean
  pageSize: { width: number; height: number }
  onCommand: (command: SourceCommandKind) => void
  onAction: (action: DocumentBlockContextAction) => void
  onExpandedChange?: (expanded: boolean) => void
}): JSX.Element {
  const anchor = target.boxes[0]
  const overlay = createPageOverlaySelectionBox({ box: anchor, pageSize })
  const retainContext = (event: PointerEvent<HTMLButtonElement>): void => {
    event.preventDefault()
    event.stopPropagation()
  }
  const style: CSSProperties = {
    left: `calc(${overlay.leftPercent}% - ${createPageWidthPercent(
      DOCUMENT_BLOCK_CONTEXT_GAP,
      pageSize.width
    )}%)`,
    top: `${overlay.topPercent + overlay.heightPercent / 2}%`
  }
  return (
    <div
      className="documentBlockContextHandle"
      data-document-interactive="true"
      data-visible={visible}
      data-testid="document-block-context-handle"
      aria-hidden={!visible}
      inert={visible ? undefined : true}
      style={style}
      onPointerDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <IconGripVertical size={13} stroke={1.8} aria-hidden="true" />
      <DocumentBlockTypeControl
        context={target.context}
        showDisclosure={false}
        onCommand={onCommand}
        onPointerDown={retainContext}
        onOpenChange={onExpandedChange}
        renderMenu={(close) => (
          <DocumentBlockContextMenu
            target={target}
            onCommand={(command) => {
              close()
              onCommand(command)
            }}
            onAction={(action) => {
              close()
              onAction(action)
            }}
            onPointerDown={retainContext}
          />
        )}
      />
    </div>
  )
}

function createPageWidthPercent(distance: number, pageWidth: number): number {
  if (pageWidth <= 0) return 0
  return Math.round((distance / pageWidth) * 1_000_000) / 10_000
}

function DocumentBlockContextMenu({
  target,
  onCommand,
  onAction,
  onPointerDown
}: {
  target: DocumentContextChromeTarget
  onCommand: (command: SourceCommandKind) => void
  onAction: (action: DocumentBlockContextAction) => void
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
}): JSX.Element {
  const { t } = useI18n()
  const canIndentList =
    target.context.kind === 'bulletList' || target.context.kind === 'numberedList'
  return (
    <span
      className="documentBlockContextMenu"
      data-testid="document-block-context-menu"
      role="menu"
    >
      <span className="documentBlockContextSectionLabel">
        {t('documentContext.blockType')}
      </span>
      <DocumentBlockTypeGrid
        context={target.context}
        onCommand={onCommand}
        onPointerDown={onPointerDown}
      />
      {canIndentList ? (
        <span className="documentBlockContextMenuSection">
          <BlockActionButton
            action="outdent"
            label={t('documentContext.outdent')}
            icon={<IconIndentDecrease size={15} stroke={1.8} />}
            onPointerDown={onPointerDown}
            onClick={() => onCommand('outdentList')}
          />
          <BlockActionButton
            action="indent"
            label={t('documentContext.indent')}
            icon={<IconIndentIncrease size={15} stroke={1.8} />}
            onPointerDown={onPointerDown}
            onClick={() => onCommand('indentList')}
          />
        </span>
      ) : null}
      <span className="documentBlockContextMenuSection">
        <BlockActionButton action="editSource" label={t('documentContext.editSource')} icon={<IconBraces size={15} stroke={1.8} />} onPointerDown={onPointerDown} onClick={() => onAction('editSource')} />
        <BlockActionButton action="copy" label={t('menu.copy')} icon={<IconCopy size={15} stroke={1.8} />} onPointerDown={onPointerDown} onClick={() => onAction('copy')} />
        <BlockActionButton action="duplicateBelow" label={t('nodes.duplicateBelow')} icon={<IconCopyPlus size={15} stroke={1.8} />} onPointerDown={onPointerDown} onClick={() => onAction('duplicateBelow')} />
        <BlockActionButton action="cut" label={t('menu.cut')} icon={<IconCut size={15} stroke={1.8} />} onPointerDown={onPointerDown} onClick={() => onAction('cut')} />
        <BlockActionButton action="delete" label={t('documentContext.delete')} icon={<IconTrash size={15} stroke={1.8} />} onPointerDown={onPointerDown} onClick={() => onAction('delete')} />
      </span>
      <span className="documentBlockContextMenuSection">
        <BlockActionButton action="insertBelow" label={t('documentContext.insertBelow')} icon={<IconPlus size={15} stroke={1.8} />} onPointerDown={onPointerDown} onClick={() => onAction('insertBelow')} />
      </span>
    </span>
  )
}

function BlockActionButton({
  action,
  label,
  icon,
  onPointerDown,
  onClick
}: {
  action: string
  label: string
  icon: JSX.Element
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      role="menuitem"
      data-block-action={action}
      onPointerDown={onPointerDown}
      onClick={onClick}
    >
      {icon}
      <strong>{label}</strong>
    </button>
  )
}

export function DocumentBlankLineInsertButton({
  position,
  visible,
  pageSize,
  onOpenQuickInsert
}: {
  position: EditorState['selectedRenderedPositions'][number]
  visible: boolean
  pageSize: { width: number; height: number }
  onOpenQuickInsert: (invocation: QuickInsertInvocation) => void
}): JSX.Element {
  const { t } = useI18n()
  const overlay = createPageOverlayCaretBox({ position, pageSize })
  return (
    <button
      type="button"
      className="documentBlankLineInsertButton"
      data-visible={visible}
      data-testid="document-blank-line-insert"
      aria-hidden={!visible}
      aria-label={t('documentContext.insert')}
      tabIndex={visible ? 0 : -1}
      title={t('documentContext.insert')}
      style={{
        left: `${overlay.leftPercent}%`,
        top: `${overlay.topPercent}%`
      }}
      onPointerDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onClick={(event) => {
        event.stopPropagation()
        onOpenQuickInsert('blank-line')
      }}
    >
      <IconPlus size={16} stroke={1.8} />
    </button>
  )
}
