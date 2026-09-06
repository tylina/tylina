import type {
  ClipboardEvent as ReactClipboardEvent,
  CompositionEvent as ReactCompositionEvent,
  FormEvent as ReactFormEvent,
  JSX,
  KeyboardEvent,
  ReactNode
} from 'react'

import type { SourceEditorDiagnosticMarker } from '../source-editor/language-service/bridge'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceLensLanguageContext } from '../source-lens/language-context'
import type { SourceLensDraft, SourceLensHistoryRequest } from '../source-lens/model'
import type { EditorCompileQueueRequest } from '../compile/flow'
import {
  createDocumentTargetAnchorCaretPositions,
  shouldRetainDocumentInputBridgePlacement,
  type DocumentArrowDirection,
  type DocumentWhitespaceHint,
  type EditorState,
  type IncrementalSvgRenderStateResult
} from '../editor/state'
import {
  PreviewPane,
  type ActiveWhitespaceHintDisplay,
  type IncrementalSvgRenderJob,
  type PreviewPagePoint,
  type PreviewPagePointerPoint
} from './preview-pane'
import type { SourceDocumentMirrorFeedback } from './source-document-mirror'
import type {
  ContentInputFormat,
  ContentPasteSession
} from '../clipboard/content-import-model'
import type {
  DocumentCopyChoice,
  DocumentCopySession
} from '../clipboard/document-copy-model'
import type { AppLocale } from '@tylina/editor-host/locale'
import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'
import type {
  SelectedVisualStructure,
  SelectionFormatCommand
} from './selection-toolbar'
import type { DocumentContextChromeTarget } from './use-document-context-chrome'
import type { DocumentBlockContextAction } from './context-chrome'
import type { useDocumentLinkEditor } from './use-document-link-editor'
import type { DocumentFindController } from './find/use-document-find'
import { DocumentFindPanel } from './find/ui'
import type { QuickInsertInvocation } from '../quick-insert/model'
import { createSelectionBlockTarget } from './selection-block-target'
import type {
  DocumentContext,
  DocumentLinkTarget,
  SourceCommandKind
} from '@tylina/document-intelligence'
import type {
  DocumentFunctionArgumentEditor
} from './use-document-function-argument-editor'
import type { SlidesWorkspaceModel } from './slides-workspace'

export interface DocumentPaneProps {
  state: EditorState
  slidesWorkspace: SlidesWorkspaceModel
  slidesModeEnabled: boolean
  slidesModePresenterAvailable: boolean
  onEnterSlidesPresenter: (pageOrdinal: number) => void
  onExitSlidesMode: () => void
  sourceMirrorFeedback: SourceDocumentMirrorFeedback
  sourceMirrorRevealKey: string | null
  presentedDocumentCaretPositions: EditorState['selectedRenderedPositions']
  presentedDocumentSelectionBoxes: EditorState['selectedRenderedSelectionBoxes']
  documentNodePreviewBoxes: EditorState['selectedRenderedSelectionBoxes']
  externalEditTransitionBoxes: EditorState['selectedRenderedSelectionBoxes']
  externalEditTransitionPhase: 'remove' | 'add' | null
  externalEditTransitionRevealKey: string | null
  externalEditTransitionMotionKey: string | null
  documentCaretMappingPending: boolean
  documentCaretPresentationKey: string | null
  documentSelectionMappingPending: boolean
  documentWhitespaceHint: DocumentWhitespaceHint | null
  documentBlankLineInsertionActive: boolean
  whitespaceHintDisplay: ActiveWhitespaceHintDisplay | null
  preambleArea: ReactNode
  documentFind: DocumentFindController
  sourceLensDraft: SourceLensDraft | null
  sourceLensHistoryRequest: SourceLensHistoryRequest | null
  sourceLensPendingFinish: boolean
  sourceLensOwnedToolActive: boolean
  contentPasteSession: ContentPasteSession | null
  documentCopySession: DocumentCopySession | null
  locale: AppLocale
  documentFocusRequest: number
  canCommitSourceLensDraft: boolean
  canOpenSourceLens: boolean
  sourceLensLanguageContext: SourceLensLanguageContext | null
  isSourceLensLanguageServiceDocumentSynced: boolean
  sourceEditorLanguageServiceSession: SourceEditorLanguageServiceSession | null
  sourceEditorDiagnosticMarkers: SourceEditorDiagnosticMarker[]
  incrementalSvgRenderJob: IncrementalSvgRenderJob | null
  canUseDocumentIntelligence: boolean
  canHandleDocumentKeys: boolean
  canCopyDocument: boolean
  canCutDocument: boolean
  canEditDocument: boolean
  canCaptureDocumentInput?: boolean
  onIncrementalSvgRenderResult: (
    request: EditorCompileQueueRequest,
    result: IncrementalSvgRenderStateResult
  ) => void
  onIncrementalSvgRenderError: (
    request: EditorCompileQueueRequest,
    error: unknown
  ) => void
  onIncrementalSvgRendererReset: () => void
  onPagePoint: (hit: PreviewPagePoint) => void
  onPageFollowLink: (hit: PreviewPagePoint) => Promise<DocumentLinkTarget | null>
  onPageDragStart: (hit: PreviewPagePointerPoint) => void
  onPageDragMove: (hit: PreviewPagePointerPoint) => void
  onPageDragEnd: (hit: PreviewPagePointerPoint) => Promise<void>
  onPageDragCancel: () => void
  onPageDoubleClick: (hit: PreviewPagePoint) => void
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  onCopy: (event: ReactClipboardEvent<HTMLElement>) => void
  onCut: (event: ReactClipboardEvent<HTMLElement>) => void
  onPaste: (event: ReactClipboardEvent<HTMLElement>) => void
  onCompositionStart: (event: ReactCompositionEvent<HTMLElement>) => void
  onCompositionUpdate: (event: ReactCompositionEvent<HTMLElement>) => void
  onCompositionEnd: (event: ReactCompositionEvent<HTMLElement>) => void
  onInput: (event: ReactFormEvent<HTMLTextAreaElement>) => void
  onContextMenu: () => void
  onActivateDocumentSurface: () => void
  onOpenSourceLens: () => void
  selectionContext: DocumentContext | null
  functionArgumentEditor: DocumentFunctionArgumentEditor
  hoverContextTarget: DocumentContextChromeTarget | null
  documentLinkEditor: ReturnType<typeof useDocumentLinkEditor>
  onPageHover: (hit: PreviewPagePoint) => void
  onClearHoverContext: () => void
  onBlockCommand: (
    command: SourceCommandKind,
    target?: DocumentContextChromeTarget
  ) => void
  onBlockAction: (
    action: DocumentBlockContextAction,
    target: DocumentContextChromeTarget
  ) => void
  onOpenQuickInsert: (invocation: QuickInsertInvocation) => void
  selectedVisualStructure: SelectedVisualStructure | null
  onFormatSelection: (command: SelectionFormatCommand) => void
  onTextColorSelection: (color: string) => void
  onExpandSelection: () => void
  onShrinkSelection: () => void
  onOpenTableEditor: () => void
  onOpenMermaidEditor: () => void
  onAskAgent?: (skillId?: WorkspaceAgentSkillId) => void
  onCopySelection?: () => void
  onCutSelection?: () => void
  onShowSelectionInNodes: () => void
  onChangeSourceLensDraft: (value: string) => void
  onCommitSourceLens: () => void
  onCancelSourceLens: () => void
  onDismissSourceLens: () => void
  onRequestSourceLensFinish: (direction?: DocumentArrowDirection) => void
  onSelectContentPasteFormat: (format: ContentInputFormat) => void
  onDismissContentPaste: () => void
  onSelectDocumentCopyChoice: (choice: DocumentCopyChoice) => void
  onDismissDocumentCopy: () => void
}

export function DocumentPane({
  state,
  slidesWorkspace,
  slidesModeEnabled,
  slidesModePresenterAvailable,
  onEnterSlidesPresenter,
  onExitSlidesMode,
  sourceMirrorFeedback,
  sourceMirrorRevealKey,
  presentedDocumentCaretPositions,
  presentedDocumentSelectionBoxes,
  documentNodePreviewBoxes,
  externalEditTransitionBoxes,
  externalEditTransitionPhase,
  externalEditTransitionRevealKey,
  externalEditTransitionMotionKey,
  documentCaretMappingPending,
  documentCaretPresentationKey,
  documentSelectionMappingPending,
  documentWhitespaceHint,
  documentBlankLineInsertionActive,
  whitespaceHintDisplay,
  preambleArea,
  documentFind,
  sourceLensDraft,
  sourceLensHistoryRequest,
  sourceLensPendingFinish,
  sourceLensOwnedToolActive,
  contentPasteSession,
  documentCopySession,
  locale,
  documentFocusRequest,
  canCommitSourceLensDraft,
  canOpenSourceLens,
  sourceLensLanguageContext,
  isSourceLensLanguageServiceDocumentSynced,
  sourceEditorLanguageServiceSession,
  sourceEditorDiagnosticMarkers,
  incrementalSvgRenderJob,
  canUseDocumentIntelligence,
  canHandleDocumentKeys,
  canCopyDocument,
  canCutDocument,
  canEditDocument,
  canCaptureDocumentInput = canEditDocument,
  onIncrementalSvgRenderResult,
  onIncrementalSvgRenderError,
  onIncrementalSvgRendererReset,
  onPagePoint,
  onPageFollowLink,
  onPageDragStart,
  onPageDragMove,
  onPageDragEnd,
  onPageDragCancel,
  onPageDoubleClick,
  onKeyDown,
  onCopy,
  onCut,
  onPaste,
  onCompositionStart,
  onCompositionUpdate,
  onCompositionEnd,
  onInput,
  onContextMenu,
  onActivateDocumentSurface,
  onOpenSourceLens,
  selectionContext,
  functionArgumentEditor,
  hoverContextTarget,
  documentLinkEditor,
  onPageHover,
  onClearHoverContext,
  onBlockCommand,
  onBlockAction,
  onOpenQuickInsert,
  selectedVisualStructure,
  onFormatSelection,
  onTextColorSelection,
  onExpandSelection,
  onShrinkSelection,
  onOpenTableEditor,
  onOpenMermaidEditor,
  onAskAgent,
  onCopySelection,
  onCutSelection,
  onShowSelectionInNodes,
  onChangeSourceLensDraft,
  onCommitSourceLens,
  onCancelSourceLens,
  onDismissSourceLens,
  onRequestSourceLensFinish,
  onSelectContentPasteFormat,
  onDismissContentPaste,
  onSelectDocumentCopyChoice,
  onDismissDocumentCopy
}: DocumentPaneProps): JSX.Element {
  const isSourceMirrorActive = state.activeEditingSurface === 'source'
  const documentTargetCaretPositions = createDocumentTargetAnchorCaretPositions(state)
  const selectedDocumentCaretPositions = documentTargetCaretPositions.length > 0
    ? documentTargetCaretPositions
    : state.selectedRenderedPositions
  const presentedDocumentCaretFeedback = documentTargetCaretPositions.length > 0
    ? documentTargetCaretPositions
    : presentedDocumentCaretPositions
  const renderedFeedbackRevealKey = isSourceMirrorActive
    ? sourceMirrorRevealKey
    : createDocumentFeedbackRevealKey({
        state,
        sourceLensDraft,
        documentFind,
        documentFocusRequest
      })
  const selectionBlockTarget = isSourceMirrorActive
    ? null
    : createSelectionBlockTarget({
        context: selectionContext,
        selectedRange: state.selectedSourceRange,
        boxes: state.selectedRenderedSelectionBoxes,
        sourceRevision: state.workspace.sourceRevision,
        renderGeneration: state.workspace.renderGeneration
      })
  const previewSessionKey = [
    state.workspace.rootPath,
    state.workspace.mainFilePath
  ].join('\u001f')
  return (
    <PreviewPane
      key={previewSessionKey}
      svgPages={state.preview.svgPages}
      slidesModeController={slidesWorkspace.navigation}
      slidesWorkspace={slidesWorkspace}
      slidesModeEnabled={slidesModeEnabled}
      slidesModePresenterAvailable={slidesModePresenterAvailable}
      onEnterSlidesPresenter={onEnterSlidesPresenter}
      onExitSlidesMode={onExitSlidesMode}
      documentWhitespaceHint={documentWhitespaceHint}
      documentBlankLineInsertionActive={documentBlankLineInsertionActive}
      whitespaceHintDisplay={whitespaceHintDisplay}
      documentPreambleArea={preambleArea}
      documentFindPanel={<DocumentFindPanel controller={documentFind} />}
      documentFindOverlayBoxes={documentFind.overlayBoxes}
      selectedRenderedPositions={
        isSourceMirrorActive ? sourceMirrorFeedback.positions : selectedDocumentCaretPositions
      }
      presentedRenderedPositions={
        isSourceMirrorActive
          ? sourceMirrorFeedback.positions
          : presentedDocumentCaretFeedback
      }
      selectedRenderedSelectionBoxes={
        isSourceMirrorActive
          ? sourceMirrorFeedback.selectionBoxes
          : state.selectedRenderedSelectionBoxes
      }
      presentedRenderedSelectionBoxes={
        isSourceMirrorActive
          ? sourceMirrorFeedback.selectionBoxes
          : presentedDocumentSelectionBoxes
      }
      documentNodePreviewBoxes={documentNodePreviewBoxes}
      externalEditTransitionBoxes={externalEditTransitionBoxes}
      externalEditTransitionPhase={externalEditTransitionPhase}
      externalEditTransitionRevealKey={externalEditTransitionRevealKey}
      externalEditTransitionMotionKey={externalEditTransitionMotionKey}
      caretMappingPending={
        !isSourceMirrorActive && documentCaretMappingPending
      }
      caretPresentationKey={
        isSourceMirrorActive ? null : documentCaretPresentationKey
      }
      selectionMappingPending={
        !isSourceMirrorActive && documentSelectionMappingPending
      }
      showSelectionSummary={
        !isSourceMirrorActive &&
        state.documentStructureSelectionReturnTarget !== null
      }
      renderedFeedbackScrollAlignment={
        isSourceMirrorActive && sourceMirrorFeedback.positions.length > 0
          ? 'center'
          : 'nearest'
      }
      renderedFeedbackRevealKey={renderedFeedbackRevealKey}
      sourceLensDraft={sourceLensDraft}
      sourceLensHistoryRequest={sourceLensHistoryRequest}
      sourceLensPendingFinish={sourceLensPendingFinish}
      sourceLensOwnedToolActive={sourceLensOwnedToolActive}
      contentPasteSession={contentPasteSession}
      documentCopySession={documentCopySession}
      locale={locale}
      preserveInputBridgePlacement={
        !sourceLensDraft && shouldRetainDocumentInputBridgePlacement(state)
      }
      documentFocusRequest={documentFocusRequest}
      canCommitSourceLensDraft={canCommitSourceLensDraft}
      canOpenSourceLens={canOpenSourceLens}
      sourceLensLanguageContext={sourceLensLanguageContext}
      isSourceLensLanguageServiceDocumentSynced={isSourceLensLanguageServiceDocumentSynced}
      sourceEditorLanguageServiceSession={sourceEditorLanguageServiceSession}
      sourceEditorDiagnosticMarkers={sourceEditorDiagnosticMarkers}
      previewKind={state.preview.kind}
      compileStatus={state.compileStatus}
      compileError={state.compileError}
      incrementalSvgRenderJob={incrementalSvgRenderJob}
      onIncrementalSvgRenderResult={onIncrementalSvgRenderResult}
      onIncrementalSvgRenderError={onIncrementalSvgRenderError}
      onIncrementalSvgRendererReset={onIncrementalSvgRendererReset}
      onPagePoint={canUseDocumentIntelligence ? onPagePoint : undefined}
      onPageFollowLink={canUseDocumentIntelligence ? onPageFollowLink : undefined}
      onPageDragStart={canUseDocumentIntelligence ? onPageDragStart : undefined}
      onPageDragMove={canUseDocumentIntelligence ? onPageDragMove : undefined}
      onPageDragEnd={canUseDocumentIntelligence ? onPageDragEnd : undefined}
      onPageDragCancel={canUseDocumentIntelligence ? onPageDragCancel : undefined}
      onPageDoubleClick={canUseDocumentIntelligence ? onPageDoubleClick : undefined}
      onKeyDown={canHandleDocumentKeys ? onKeyDown : undefined}
      onCopy={canCopyDocument ? onCopy : undefined}
      onCut={canCutDocument ? onCut : undefined}
      onPaste={canCaptureDocumentInput ? onPaste : undefined}
      onCompositionStart={canCaptureDocumentInput ? onCompositionStart : undefined}
      onCompositionUpdate={canCaptureDocumentInput ? onCompositionUpdate : undefined}
      onCompositionEnd={canCaptureDocumentInput ? onCompositionEnd : undefined}
      onInput={canCaptureDocumentInput ? onInput : undefined}
      onContextMenu={onContextMenu}
      onActivateDocumentSurface={onActivateDocumentSurface}
      onOpenSourceLens={onOpenSourceLens}
      contextChromeEnabled={!isSourceMirrorActive && canUseDocumentIntelligence}
      selectionContext={selectionContext}
      functionArgumentEditor={functionArgumentEditor}
      selectionBlockTarget={selectionBlockTarget}
      hoverContextTarget={hoverContextTarget}
      linkEditorTarget={documentLinkEditor.target}
      onPageHover={onPageHover}
      onClearHoverContext={onClearHoverContext}
      onBlockCommand={onBlockCommand}
      onBlockAction={onBlockAction}
      onCommitLinkEdit={documentLinkEditor.commit}
      onOpenQuickInsert={onOpenQuickInsert}
      selectedVisualStructure={selectedVisualStructure}
      onFormatSelection={onFormatSelection}
      onTextColorSelection={onTextColorSelection}
      canShrinkSelection={state.selectionLadderStack.length > 0}
      onExpandSelection={onExpandSelection}
      onShrinkSelection={onShrinkSelection}
      onOpenTableEditor={onOpenTableEditor}
      onOpenMermaidEditor={onOpenMermaidEditor}
      onAskAgent={onAskAgent}
      onCopySelection={onCopySelection}
      onCutSelection={onCutSelection}
      onShowSelectionInNodes={onShowSelectionInNodes}
      onChangeSourceLensDraft={onChangeSourceLensDraft}
      onCommitSourceLens={onCommitSourceLens}
      onCancelSourceLens={onCancelSourceLens}
      onDismissSourceLens={onDismissSourceLens}
      onRequestSourceLensFinish={onRequestSourceLensFinish}
      onSelectContentPasteFormat={onSelectContentPasteFormat}
      onDismissContentPaste={onDismissContentPaste}
      onSelectDocumentCopyChoice={onSelectDocumentCopyChoice}
      onDismissDocumentCopy={onDismissDocumentCopy}
    />
  )
}

export function createDocumentFeedbackRevealKey({
  state,
  sourceLensDraft,
  documentFind,
  documentFocusRequest
}: {
  state: EditorState
  sourceLensDraft: SourceLensDraft | null
  documentFind: DocumentFindController
  documentFocusRequest: number
}): string | null {
  if (sourceLensDraft) {
    return JSON.stringify([
      'lens',
      state.workspace.rootPath,
      sourceLensDraft.sessionId,
      sourceLensDraft.range.filePath,
      sourceLensDraft.range.start.offset,
      sourceLensDraft.range.end.offset,
      sourceLensDraft.value.length
    ])
  }

  if (documentFind.overlayBoxes.some(({ active }) => active)) {
    return JSON.stringify([
      'find',
      state.workspace.rootPath,
      documentFind.query,
      documentFind.matchCase,
      documentFind.activeIndex,
      documentFind.resultCount
    ])
  }

  const range = state.selectedSourceRange
  if (!range) return null
  const recovery = state.documentAnchorPageCountRecovery
  return JSON.stringify([
    'document',
    state.workspace.rootPath,
    range.filePath,
    range.start.offset,
    range.end.offset,
    recovery?.direction ?? null,
    recovery?.skippedRange.start.offset ?? null,
    recovery?.skippedRange.end.offset ?? null,
    documentFocusRequest
  ])
}
