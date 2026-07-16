import { useEffect, useState, type JSX } from 'react'
import type { DocumentContext, SourceCommandKind } from '@tylina/document-intelligence'

import type { EditorState } from '../editor/state'
import {
  DocumentBlankLineInsertButton,
  DocumentBlockContextHandle,
  type DocumentBlockContextAction
} from './context-chrome'
import {
  DocumentSelectionToolbar,
  type SelectionFormatCommand
} from './selection-toolbar'
import type { DocumentContextChromeTarget } from './use-document-context-chrome'

const CONTEXT_CHROME_EXIT_MS = 120

export function DocumentContextChromeLayer({
  pageIndex,
  pageSize,
  canShowSelection,
  canShowBlock,
  canShowBlankLine,
  canOpenSourceLens,
  hasSourceLensDraft,
  hasContentPasteSession,
  selectionAnchorBox,
  selectionAvoidanceBoxes,
  selectionContext,
  hoverTarget,
  blankLinePosition,
  selectedVisualStructure,
  onOpenSourceLens,
  onFormatSelection,
  onOpenTableEditor,
  onOpenMermaidEditor,
  onBlockCommand,
  onBlockAction,
  onBlockMenuExpandedChange,
  onOpenQuickInsert
}: {
  pageIndex: number
  pageSize: { width: number; height: number }
  canShowSelection: boolean
  canShowBlock: boolean
  canShowBlankLine: boolean
  canOpenSourceLens: boolean
  hasSourceLensDraft: boolean
  hasContentPasteSession: boolean
  selectionAnchorBox: EditorState['selectedRenderedSelectionBoxes'][number] | null
  selectionAvoidanceBoxes: EditorState['selectedRenderedSelectionBoxes']
  selectionContext: DocumentContext | null
  hoverTarget: DocumentContextChromeTarget | null
  blankLinePosition: EditorState['selectedRenderedPositions'][number] | null
  selectedVisualStructure: 'table' | 'mermaid' | null
  onOpenSourceLens?: () => void
  onFormatSelection?: (command: SelectionFormatCommand) => void
  onOpenTableEditor?: () => void
  onOpenMermaidEditor?: () => void
  onBlockCommand?: (
    command: SourceCommandKind,
    target?: DocumentContextChromeTarget
  ) => void
  onBlockAction?: (
    action: DocumentBlockContextAction,
    target: DocumentContextChromeTarget
  ) => void
  onBlockMenuExpandedChange?: (expanded: boolean) => void
  onOpenQuickInsert?: () => void
}): JSX.Element {
  const [presentedBlockTarget, setPresentedBlockTarget] =
    useState<DocumentContextChromeTarget | null>(null)
  const [isBlockVisible, setIsBlockVisible] = useState(false)
  const [presentedBlankLinePosition, setPresentedBlankLinePosition] =
    useState<EditorState['selectedRenderedPositions'][number] | null>(null)
  const [isBlankLineVisible, setIsBlankLineVisible] = useState(false)

  useEffect(() => {
    if (canShowBlock && hoverTarget) {
      setPresentedBlockTarget(hoverTarget)
      setIsBlockVisible(true)
      return
    }
    setIsBlockVisible(false)
    if (!presentedBlockTarget) return
    const timer = window.setTimeout(
      () => setPresentedBlockTarget(null),
      CONTEXT_CHROME_EXIT_MS
    )
    return () => window.clearTimeout(timer)
  }, [canShowBlock, hoverTarget, presentedBlockTarget])

  useEffect(() => {
    if (canShowBlankLine && blankLinePosition) {
      setPresentedBlankLinePosition(blankLinePosition)
      setIsBlankLineVisible(true)
      return
    }
    setIsBlankLineVisible(false)
    if (!presentedBlankLinePosition) return
    const timer = window.setTimeout(
      () => setPresentedBlankLinePosition(null),
      CONTEXT_CHROME_EXIT_MS
    )
    return () => window.clearTimeout(timer)
  }, [blankLinePosition, canShowBlankLine, presentedBlankLinePosition])

  return (
    <>
      {canShowSelection &&
      canOpenSourceLens &&
      !hasSourceLensDraft &&
      !hasContentPasteSession &&
      selectionAnchorBox &&
      onOpenSourceLens &&
      onFormatSelection &&
      onOpenTableEditor ? (
        <DocumentSelectionToolbar
          anchorBox={selectionAnchorBox}
          selectionBoxes={selectionAvoidanceBoxes}
          pageSize={pageSize}
          selectedVisualStructure={selectedVisualStructure}
          context={selectionContext}
          onFormat={onFormatSelection}
          onBlockCommand={(command) => onBlockCommand?.(command)}
          onOpenSourceLens={onOpenSourceLens}
          onOpenTableEditor={onOpenTableEditor}
          onOpenMermaidEditor={() => onOpenMermaidEditor?.()}
        />
      ) : null}
      {presentedBlockTarget?.boxes[0]?.pageIndex === pageIndex &&
      onBlockCommand &&
      onBlockAction ? (
        <DocumentBlockContextHandle
          target={presentedBlockTarget}
          visible={isBlockVisible}
          pageSize={pageSize}
          onCommand={(command) => onBlockCommand(command, presentedBlockTarget)}
          onAction={(action) => onBlockAction(action, presentedBlockTarget)}
          onExpandedChange={onBlockMenuExpandedChange}
        />
      ) : null}
      {presentedBlankLinePosition?.pageIndex === pageIndex &&
      onOpenQuickInsert ? (
        <DocumentBlankLineInsertButton
          position={presentedBlankLinePosition}
          visible={isBlankLineVisible}
          pageSize={pageSize}
          onOpenQuickInsert={onOpenQuickInsert}
        />
      ) : null}
    </>
  )
}
