export {
  createDocumentWhitespaceHint,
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
  DocumentDeletionGranularity,
  DocumentDeletionDirection,
  DocumentInvisibleSourceTarget,
  DocumentMoveGranularity,
  DocumentProviderCoarseTarget,
  DocumentStructureSelectionOriginKind,
  DocumentStructureSelectionReturnTarget,
  DocumentTargetMoveIntent,
  EditingSurface,
  EditorState,
  Mode,
  PendingDocumentSourcePatch,
  PendingSourcePatch,
  SourceLensPreviewPatch
} from './types'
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
  createRenderedEventDetail,
  createTestModeSnapshot,
  emitRenderedEvent
} from './rendered-event'
export type { TestModeSnapshot } from './rendered-event'
export {
  createCompileErrorSummary,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createRenderedHitForPagePoint
} from './state/compile'
export { applyEditorHistoryRedo, applyEditorHistoryUndo } from './state/history'
export {
  applyAtomicSourceEdit,
  type AtomicSourceEdit
} from './state/atomic-source-edit'
export {
  applyDocumentDoubleClickSelection,
  applyDocumentDragSelection,
  applyDocumentShiftClickSelection,
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  canApplyResolvedDocumentDragSelection
} from './state/document-selection'
export {
  applyIncrementalSvgRenderResult,
  applyRenderedSvgPages
} from './state/rendered'
export {
  applySelectedRenderedPositions,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedPositions,
  canResolveSelectedRenderedSelection,
  shouldOpenDocumentSelectionLensOnEnter,
  shouldRenderDocumentSourceSelectionRange
} from './state/rendered-feedback'
export {
  canApplyDocumentTargetMoveResolution,
  createDocumentTargetMoveWorkspace
} from './state/document-target-workspace'
export {
  applySelectedSourceRange,
  applySourceEditorSelection
} from './state/source-selection'
export {
  applySourceLensPreviewDraft,
  cancelSourceLensPreviewDraft,
  commitSourceLensPreviewDraft
} from './state/source-lens'
export {
  applyDocumentBackspace,
  applyDocumentCompositionCancel,
  applyDocumentCompositionCommit,
  applyDocumentCompositionPreview,
  applyDocumentCut,
  applyDocumentDelete,
  applyDocumentInsertLineBelow,
  applyDocumentPaste,
  applyDocumentTextInput
} from './state/document-editing'
export {
  openEditorSourceFile,
  switchEditorWorkspaceMainFile,
  updateEditorSource,
  updateEditorSourceFile
} from './state/source-file'
export {
  activateDocumentEditingSurface,
  activateSourceEditingSurface,
  setEditorMode
} from './state/mode'
export { markEditorCompileFailed, markEditorCompiling } from './state/status'

export {
  applyDocumentCaretMappingResult,
  applyDocumentCaretMove,
  applyDocumentDeletionTargetResolution,
  applyDocumentProviderMissPlaceholderAnchor,
  applyDocumentSelectionMove,
  applyDocumentStructureSelectionRange,
  applyDocumentTargetMoveIntent,
  applySelectedRenderedSelectionBoxes,
  createDocumentCaretMoveTargetRange,
  createDocumentDeletionTargetContext,
  createDocumentDeletionTargetProbeRange,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveIntent
} from './state/document-targets'
