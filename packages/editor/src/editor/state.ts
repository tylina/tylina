export {
  createDocumentWhitespaceHint,
  isDocumentBlankLineInsertionPoint,
  type DocumentWhitespaceHint
} from '../document/whitespace-hint'
export {
  createPageOverlayCaretBox,
  createPageOverlayPoint,
  createPageOverlaySelectionBox,
  createPagePointFromClientPoint,
  createRenderedSelectionBoxes,
  createSourceLensOverlayAnchor
} from './rendered-overlay'
export type {
  PageOverlayCaretBox,
  PageOverlayPoint,
  PageOverlaySelectionBox,
  PageRect,
  RenderedSelectionBox,
  SourceLensHorizontalPlacement,
  SourceLensOverlayAnchor,
  SourceLensVerticalPlacement
} from './rendered-overlay'
export {
  createSelectedSourceText,
  createSelectedWorkspaceSourceText,
  createSourcePaneSelectionScrollTop,
  createSourcePaneState,
  createSourceRangeBetweenSourceRanges,
  createSourceRangeForSelection,
  createSourceSelectionForRange
} from './source-pane'
export type {
  SourcePaneSelectionScrollMetrics,
  SourcePaneState,
  SourceSelection
} from './source-pane'
export type {
  IncrementalSvgRenderPage,
  IncrementalSvgRenderStateResult,
  PreviewKind,
  PreviewState
} from './preview-state'
export type {
  CompileStatus,
  DocumentAnchorPreviewPatch,
  DocumentArrowDirection,
  DocumentCompositionPreviewPatch,
  DocumentInlineMarkupProjectionSegment,
  DocumentInlineMarkupSourceProjection,
  DocumentNodeDragPreviewPatch,
  DocumentDeletionGranularity,
  DocumentDeletionDirection,
  DocumentInvisibleSourceTarget,
  DocumentInteractionScope,
  DocumentMoveGranularity,
  DocumentProviderCoarseTarget,
  DocumentStructureSelectionOriginKind,
  DocumentStructureSelectionReturnTarget,
  DocumentTargetMoveIntent,
  EditingSurface,
  EditorState,
  ExternalEditTransitionPreviewPatch,
  Mode,
  SourceCompositionPreviewPatch,
  SourceLensPreviewPatch
} from './types'
export {
  applyDocumentInlineMarkupTargetProjection,
  clearDocumentInlineMarkupSourceProjection,
  createDocumentInlineMarkupSourceProjection,
  projectDocumentInlineMarkupCaretOffset,
  projectDocumentInlineMarkupOffset,
  projectDocumentInlineMarkupSourceRange,
  readActiveDocumentInlineMarkupSourceProjection,
  rebaseDocumentInlineMarkupSourceProjection,
  restoreDocumentInlineMarkupOffset,
  restoreDocumentInlineMarkupSourceRange,
  restoreDocumentInlineMarkupTarget
} from './state/document-inline-markup-projection'
export {
  canResolveDocumentCompileTarget,
  restoreDocumentCompileHitTarget,
  restoreDocumentCompileSourceRange
} from './state/document-compile-projection'
export type {
  DocumentInlineMarkupProjectionChange
} from './state/document-inline-markup-projection'
export {
  DEFAULT_MAIN_FILE_PATH,
  createInitialEditorState,
  createInitialEditorStateFromWorkspace,
  createInitialLoadingEditorState,
  createInitialLoadingEditorStateFromWorkspace,
  initialSource
} from './initial-state'
export {
  TYLINA_RENDERED_EVENT,
  TYLINA_RENDERED_SNAPSHOT_REQUEST_EVENT,
  createRenderedEventDetail,
  createTestModeSnapshot,
  emitRenderedEvent,
  subscribeRenderedSnapshotRequests
} from './rendered-event'
export type { TestModeSnapshot } from './rendered-event'
export {
  createCompileErrorSummary,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createWorkspaceProviderInput,
  createRenderedHitForPagePoint,
  readEditorCompileInputVariant
} from './state/compile'
export type { EditorCompileInputVariant } from './state/compile'
export {
  applyDocumentDoubleClickSelection,
  applyDocumentDragSelection,
  applyDocumentSelectAll,
  applyDocumentSelectAllExpansion,
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  canApplyResolvedDocumentDragSelection,
  pickNextSelectionLadderRange
} from './state/document-selection'
export {
  applyIncrementalSvgRenderResult,
  applyRenderedSvgPages
} from './state/rendered'
export {
  applySelectedRenderedPositions,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedPositions,
  canResolveSelectedRenderedSelection
} from './state/rendered-feedback'
export {
  assertDocumentFeedbackInvariant,
  hasActiveDocumentFeedback,
  inspectDocumentFeedbackInvariant
} from './state/document-feedback-invariant'
export type {
  DocumentFeedbackInspection,
  DocumentFeedbackKind,
  DocumentFeedbackProjection
} from './state/document-feedback-invariant'
export {
  canApplyDocumentEditTargetResolution,
  canApplyDocumentTargetMoveResolution,
  createDocumentTargetMoveWorkspace
} from './state/document-target-workspace'
export {
  canDocumentInteractWithSourceRange,
  createDocumentInteractableFilePaths
} from './state/document-interaction-scope'
export {
  canDocumentFileNavigationPolicyInteractWithFilePath,
  canDocumentFileNavigationPolicyInteractWithRange,
  createDefaultDocumentFileNavigationPolicy,
  isDocumentFileInvisible,
  normalizeDocumentFileNavigationPolicy,
  toggleDocumentFileFocusPolicy,
  toggleDocumentFileFocus,
  toggleDocumentFileInvisiblePolicy,
  toggleDocumentFileInvisible
} from './state/document-file-navigation'
export type { DocumentFileNavigationPolicy } from '@tylina/editor-host/workspace-persistence'
export {
  canAcceptDocumentInput,
  createDocumentTargetAnchorCaretPositions,
  shouldRetainDocumentInputBridgePlacement
} from './state/document-editing'
export {
  canResolveDocumentAnchorFramePresentation,
  createDocumentAnchorFrameProbe,
  guardDocumentAnchorPageCount,
  rejectDocumentAnchorPageCountChange,
  resolveDocumentAnchorFramePresentation
} from './state/document-anchor-frame-stability'
export type {
  DocumentAnchorFrameInput,
  DocumentAnchorFramePresentationDecision
} from './state/document-anchor-frame-stability'
export {
  applySelectedSourceRange,
  applySourceEditorSelection
} from './state/source-selection'
export {
  applyDocumentNodeDragPreview,
  cancelDocumentNodeDragPreview
} from './state/document-node-drag-preview'
export {
  applySourceLensPreviewDraft,
  cancelSourceLensPreviewDraft
} from './state/source-lens'
export {
  applyPreambleSelection,
  applyPreamblePreviewDraft,
  cancelPreamblePreviewDraft
} from './state/preamble'
export {
  openEditorSourceFile,
  switchEditorWorkspaceMainFile
} from './state/source-file'
export {
  activateDocumentEditingSurface,
  activatePreambleEditingSurface,
  activateSourceEditingSurface,
  setEditorMode
} from './state/mode'
export {
  markEditorCompileCancelled,
  markEditorCompileFailed,
  markEditorCompiling,
  markEditorPreviewRenderFailed
} from './state/status'

export {
  applyDocumentCaretMappingResult,
  applyDocumentCaretMove,
  applyDocumentDeletionTargetResolution,
  applyDocumentPlaceholderAnchorRange,
  applyDocumentPointTargetResolution,
  applyDocumentSelectionMove,
  applyResolvedDocumentSelectionMove,
  applyDocumentStructureSelectionReturnMove,
  applyDocumentStructureSelectionRange,
  applyDocumentTargetMoveIntent,
  applySelectedRenderedSelectionBoxes,
  createDocumentCaretMoveTargetRange,
  createDocumentDeletionTargetContext,
  createDocumentDeletionTargetProbeRange,
  createDocumentSelectionMoveTargetRange,
  createDocumentTargetMoveIntent
} from './state/document-targets'
export {
  createDocumentTargetMoveContext
} from './state/document-target-move-context'
export { applyDocumentEmptySourcePlaceholderAnchor } from './state/document-empty-source-target'
export { createDocumentOpenEndedExitSourceRange } from './state/document-target-boundaries'
