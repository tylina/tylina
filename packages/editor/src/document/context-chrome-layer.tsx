import { useEffect, useState, type JSX } from 'react'
import type {
  DocumentContext,
  LinkEditorModel,
  SourceCommandKind
} from '@tylina/document-intelligence'

import type { EditorState } from '../editor/state'
import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'
import {
  DocumentBlankLineInsertButton,
  DocumentBlockContextHandle,
  type DocumentBlockContextAction
} from './context-chrome'
import {
  type SelectedVisualStructure,
  type SelectionFormatCommand
} from './selection-toolbar'
import {
  DocumentSelectionBubble,
  shouldShowPassiveDocumentSelectionSummary
} from './selection-bubble'
import type { DocumentContextChromeTarget } from './use-document-context-chrome'
import { DocumentLinkEditorControl } from './link-editor'
import type { DocumentLinkEditorTarget } from './use-document-link-editor'
import type { QuickInsertInvocation } from '../quick-insert/model'
import type { SourceLensDraft } from '../source-lens/model'
import { isInlineFunctionArgumentDraft } from '../source-lens/inline-function-argument'
import type {
  DocumentFunctionArgumentEditor
} from './use-document-function-argument-editor'

const CONTEXT_CHROME_EXIT_MS = 120
const NOOP_SELECTION_LADDER_ACTION = (): void => undefined

export function DocumentContextChromeLayer({
  pageIndex,
  pageSize,
  canShowSelection,
  canShowSelectionSummary,
  canShowBlock,
  canShowBlankLine,
  canShowLink,
  canOpenSourceLens,
  sourceLensDraft,
  hasContentPasteSession,
  selectionAnchorBox,
  selectionAvoidanceBoxes,
  selectionContext,
  functionArgumentEditor,
  onSelectionInteractionChange,
  onChangeSourceLensDraft,
  onRequestSourceLensFinish,
  onCancelSourceLens,
  selectionBlockTarget,
  hoverTarget,
  linkEditorTarget,
  blankLinePosition,
  selectedVisualStructure,
  onOpenSourceLens,
  onFormatSelection,
  onTextColorSelection,
  canShrinkSelection,
  onExpandSelection = NOOP_SELECTION_LADDER_ACTION,
  onShrinkSelection = NOOP_SELECTION_LADDER_ACTION,
  onOpenTableEditor,
  onOpenMermaidEditor,
  onAskAgent,
  onCopySelection,
  onCutSelection,
  onShowSelectionInNodes,
  onBlockCommand,
  onBlockAction,
  onBlockMenuExpandedChange,
  onCommitLinkEdit,
  onLinkEditorExpandedChange,
  onOpenQuickInsert
}: {
  pageIndex: number
  pageSize: { width: number; height: number }
  canShowSelection: boolean
  canShowSelectionSummary: boolean
  canShowBlock: boolean
  canShowBlankLine: boolean
  canShowLink: boolean
  canOpenSourceLens: boolean
  sourceLensDraft: SourceLensDraft | null
  hasContentPasteSession: boolean
  selectionAnchorBox: EditorState['selectedRenderedSelectionBoxes'][number] | null
  selectionAvoidanceBoxes: EditorState['selectedRenderedSelectionBoxes']
  selectionContext: DocumentContext | null
  functionArgumentEditor?: DocumentFunctionArgumentEditor
  onSelectionInteractionChange?: (active: boolean) => void
  onChangeSourceLensDraft?: (value: string) => void
  onRequestSourceLensFinish?: () => void
  onCancelSourceLens?: () => void
  selectionBlockTarget: DocumentContextChromeTarget | null
  hoverTarget: DocumentContextChromeTarget | null
  linkEditorTarget: DocumentLinkEditorTarget | null
  blankLinePosition: EditorState['selectedRenderedPositions'][number] | null
  selectedVisualStructure: SelectedVisualStructure | null
  onOpenSourceLens?: () => void
  onFormatSelection?: (command: SelectionFormatCommand) => void
  onTextColorSelection?: (color: string) => void
  canShrinkSelection: boolean
  onExpandSelection?: () => void
  onShrinkSelection?: () => void
  onOpenTableEditor?: () => void
  onOpenMermaidEditor?: () => void
  onAskAgent?: (skillId?: WorkspaceAgentSkillId) => void
  onCopySelection?: () => void
  onCutSelection?: () => void
  onShowSelectionInNodes?: () => void
  onBlockCommand?: (
    command: SourceCommandKind,
    target?: DocumentContextChromeTarget
  ) => void
  onBlockAction?: (
    action: DocumentBlockContextAction,
    target: DocumentContextChromeTarget
  ) => void
  onBlockMenuExpandedChange?: (expanded: boolean) => void
  onCommitLinkEdit?: (model: LinkEditorModel) => Promise<boolean>
  onLinkEditorExpandedChange?: (expanded: boolean) => void
  onOpenQuickInsert?: (invocation: QuickInsertInvocation) => void
}): JSX.Element {
  const [presentedBlockTarget, setPresentedBlockTarget] =
    useState<DocumentContextChromeTarget | null>(null)
  const [isBlockVisible, setIsBlockVisible] = useState(false)
  const [presentedBlankLinePosition, setPresentedBlankLinePosition] =
    useState<EditorState['selectedRenderedPositions'][number] | null>(null)
  const [isBlankLineVisible, setIsBlankLineVisible] = useState(false)
  const [presentedLinkTarget, setPresentedLinkTarget] =
    useState<DocumentLinkEditorTarget | null>(null)
  const [isLinkVisible, setIsLinkVisible] = useState(false)
  const showSelectionSummary = shouldShowPassiveDocumentSelectionSummary(
    selectionContext,
    selectedVisualStructure
  )
  const inlineArgumentDraft = isInlineFunctionArgumentDraft(sourceLensDraft)
    ? sourceLensDraft
    : null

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

  useEffect(() => {
    if (canShowLink && linkEditorTarget) {
      setPresentedLinkTarget(linkEditorTarget)
      setIsLinkVisible(true)
      return
    }
    setIsLinkVisible(false)
    onLinkEditorExpandedChange?.(false)
    if (!linkEditorTarget) {
      setPresentedLinkTarget(null)
      return
    }
    if (!presentedLinkTarget) return
    const timer = window.setTimeout(
      () => setPresentedLinkTarget(null),
      CONTEXT_CHROME_EXIT_MS
    )
    return () => window.clearTimeout(timer)
  }, [
    canShowLink,
    linkEditorTarget,
    onLinkEditorExpandedChange,
    presentedLinkTarget
  ])

  return (
    <>
      {(inlineArgumentDraft ||
      canShowSelection ||
      (canShowSelectionSummary && showSelectionSummary)) &&
      canOpenSourceLens &&
      (!sourceLensDraft || inlineArgumentDraft) &&
      !hasContentPasteSession &&
      selectionAnchorBox &&
      onOpenSourceLens &&
      onFormatSelection &&
      onOpenTableEditor ? (
        <DocumentSelectionBubble
          anchorBox={selectionAnchorBox}
          selectionBoxes={selectionAvoidanceBoxes}
          pageSize={pageSize}
          actionsAvailable={canShowSelection}
          showSummary={showSelectionSummary}
          inlineArgumentDraft={inlineArgumentDraft}
          selectedVisualStructure={selectedVisualStructure}
          context={selectionContext}
          functionArgumentEditor={functionArgumentEditor}
          onInteractionChange={onSelectionInteractionChange}
          onChangeSourceLensDraft={onChangeSourceLensDraft}
          onRequestSourceLensFinish={onRequestSourceLensFinish}
          onCancelSourceLens={onCancelSourceLens}
          onFormat={onFormatSelection}
          onTextColor={onTextColorSelection}
          onBlockCommand={(command) => onBlockCommand?.(command)}
          canShrinkSelection={canShrinkSelection}
          onExpandSelection={onExpandSelection}
          onShrinkSelection={onShrinkSelection}
          onOpenSourceLens={onOpenSourceLens}
          onOpenTableEditor={onOpenTableEditor}
          onOpenMermaidEditor={() => onOpenMermaidEditor?.()}
          onAskAgent={onAskAgent}
          onCopy={onCopySelection}
          onCut={onCutSelection}
          onShowInNodes={onShowSelectionInNodes}
          onDuplicateBelow={
            selectionBlockTarget?.context.structuralActions?.duplicateBelow &&
            onBlockAction
            ? () => onBlockAction('duplicateBelow', selectionBlockTarget)
            : undefined}
          onInsertBelow={
            selectionBlockTarget?.context.structuralActions?.insertBelow &&
            onBlockAction
            ? () => onBlockAction('insertBelow', selectionBlockTarget)
            : undefined}
          onDeleteBlock={
            selectionBlockTarget?.context.structuralActions?.delete &&
            onBlockAction
            ? () => onBlockAction('delete', selectionBlockTarget)
            : undefined}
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
      {presentedLinkTarget?.boxes[0]?.pageIndex === pageIndex &&
      onCommitLinkEdit &&
      onLinkEditorExpandedChange ? (
        <DocumentLinkEditorControl
          target={presentedLinkTarget}
          visible={isLinkVisible}
          pageSize={pageSize}
          onCommit={onCommitLinkEdit}
          onExpandedChange={onLinkEditorExpandedChange}
        />
      ) : null}
    </>
  )
}
