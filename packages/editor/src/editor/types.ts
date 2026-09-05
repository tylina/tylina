import type {
  DocumentInlineMarkup,
  DocumentNodeKind,
  DocumentSelectionLadderRange,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'
import type { RenderedPosition } from '@tylina/editor-host/document-intelligence'
import type { DocumentFileNavigationPolicy } from '@tylina/editor-host/workspace-persistence'
import type { RenderedSelectionBox } from './rendered-overlay'
import type { PreviewState } from './preview-state'

export type Mode = 'document' | 'source' | 'split'
export type EditingSurface = 'document' | 'source' | 'preamble'
export type DocumentInteractionScope = 'entry' | 'workspace'
export type CompileStatus =
  | 'scaffold'
  | 'first-render-pending'
  | 'first-render-failed'
  | 'idle'
  | 'compiling'
  | 'success'
  | 'failed'

export interface EditorState {
  mode: Mode
  activeEditingSurface: EditingSurface
  documentInteractionScope: DocumentInteractionScope
  documentFileNavigationPolicy: DocumentFileNavigationPolicy
  activeSourceFilePath: string
  workspace: WorkspaceState
  sourceLensPreview: SourceLensPreviewPatch | null
  preamblePreview: PreamblePreviewPatch | null
  sourceComposition: SourceCompositionPreviewPatch | null
  documentNodeDragPreview: DocumentNodeDragPreviewPatch | null
  documentComposition: DocumentCompositionPreviewPatch | null
  documentInlineMarkupProjection: DocumentInlineMarkupSourceProjection | null
  documentAnchor: DocumentAnchorPreviewPatch | null
  documentAnchorPageCountRecovery: DocumentAnchorPageCountRecovery | null
  externalEditTransition: ExternalEditTransitionPreviewPatch | null
  compileStatus: CompileStatus
  compileError: string | null
  selectedSourceRange: DocumentSelectionLadderRange | null
  selectionLadderStack: DocumentSelectionLadderRange[]
  documentStructureSelectionReturnTarget: DocumentStructureSelectionReturnTarget | null
  documentInvisibleSourceTarget: DocumentInvisibleSourceTarget | null
  documentProviderCoarseTarget: DocumentProviderCoarseTarget | null
  documentSelectionAnchorOffset: number | null
  documentSelectionFocusOffset: number | null
  selectedRenderedPositions: RenderedPosition[]
  selectedRenderedSelectionBoxes: RenderedSelectionBox[]
  preview: PreviewState
}

export interface DocumentInlineMarkupProjectionSegment {
  role: 'opening' | 'closing'
  canonicalStartOffset: number
  canonicalEndOffset: number
  /** Whole compile-only replacement, including the non-editable control delimiter. */
  projectedStartOffset: number
  projectedEndOffset: number
  /** Escaped visible source range that carries the canonical marker identity. */
  projectedVisibleStartOffset: number
  projectedVisibleEndOffset: number
}

export interface DocumentInlineMarkupSourceProjection {
  kind: 'document-inline-markup-source-projection'
  filePath: string
  sourceRevision: number
  markups: DocumentInlineMarkup[]
  segments: DocumentInlineMarkupProjectionSegment[]
  projectedSource: string
}

export interface ExternalEditTransitionPreviewPatch {
  kind: 'external-edit-transition-preview'
  sessionId: number
  draftRevision: number
  phaseIndex: number
  phaseCount: number
  phase: 'preparing' | 'remove' | 'add'
  typing: boolean
  filePath: string
  draftFiles: Record<string, string>
  focusKind: DocumentNodeKind
  focusPreview: string
  focusRange: SourceRange
  originalCompileStatus: CompileStatus
}

export interface SourceLensPreviewPatch {
  kind: 'source-lens-preview'
  sessionId: number
  draftRevision: number
  filePath: string
  originalSource: string
  draftSource: string
  sourceRange: SourceRange
  editRange: SourceRange
  selectedSourceRange: SourceRange | null
  originalSelectedRenderedPositions: RenderedPosition[]
  originalSelectedRenderedSelectionBoxes: RenderedSelectionBox[]
}

export interface PreamblePreviewPatch {
  kind: 'preamble-preview'
  sessionId: number
  draftRevision: number
  filePath: string
  originalSource: string
  draftSource: string
  sourceRange: SourceRange
  selectedSourceRange: SourceRange | null
}

export interface SourceCompositionPreviewPatch {
  kind: 'source-composition-preview'
  filePath: string
  startModelVersion: number
  currentModelVersion: number
  draftSource: string
  originalDocumentAnchor: DocumentAnchorPreviewPatch | null
}

export interface DocumentNodeDragPreviewPatch {
  kind: 'document-node-drag-preview'
  sessionId: number
  draftRevision: number
  sourceRevision: number
  filePath: string
  originalSource: string
  draftSource: string
  selectedSourceRange: SourceRange
}

export interface DocumentCompositionPreviewPatch {
  kind: 'document-composition-preview'
  sessionId: number
  draftRevision: number
  filePath: string
  originalSource: string
  draftSource: string
  sourceRange: SourceRange
  selectedSourceRange: SourceRange | null
  originalCompileStatus: CompileStatus
  originalSelectedRenderedPositions: RenderedPosition[]
  originalSelectedRenderedSelectionBoxes: RenderedSelectionBox[]
  originalDocumentAnchor: DocumentAnchorPreviewPatch | null
  originalDocumentInlineMarkupProjection:
    DocumentInlineMarkupSourceProjection | null
}

export interface DocumentAnchorPreviewPatch {
  kind: 'document-anchor-preview'
  selectedSourceRange: SourceRange
  anchorSource: string
  /** Reject this preview if its rendered physical-page count changes. */
  expectedPageCount?: number
  /** Restore this stable caret if a page-count guard rejects the preview. */
  pageCountMismatchFallbackRange?: SourceRange | null
  /** Restore the exact feedback owned by the last presented frame. */
  pageCountMismatchFallbackFeedback?: DocumentAnchorFallbackFeedback | null
  /** Resume source navigation beyond the rejected anchor in this direction. */
  pageCountMismatchDirection?: DocumentArrowDirection
}

export interface DocumentAnchorFallbackFeedback {
  selectedRenderedPositions: RenderedPosition[]
  selectedRenderedSelectionBoxes: RenderedSelectionBox[]
  documentInvisibleSourceTarget: DocumentInvisibleSourceTarget | null
  documentProviderCoarseTarget: DocumentProviderCoarseTarget | null
}

export interface DocumentAnchorPageCountRecovery {
  direction?: DocumentArrowDirection
  skippedRange: SourceRange
  stableRange: SourceRange
}

export type DocumentStructureSelectionOriginKind =
  | 'text-caret'
  | 'placeholder-anchor'
  | 'source-range'

export interface DocumentStructureSelectionReturnTarget {
  enteredByDirection: DocumentArrowDirection
  originRange: SourceRange
  originKind: DocumentStructureSelectionOriginKind
  openEnded?: boolean
}

export interface DocumentInvisibleSourceTarget {
  enteredByDirection: DocumentArrowDirection
  range: SourceRange
  returnRange: SourceRange
  anchorBoxes: RenderedSelectionBox[]
  openEnded?: boolean
}

export interface DocumentProviderCoarseTarget {
  enteredByDirection: DocumentArrowDirection
  range: SourceRange
  returnRange: SourceRange
  anchorBoxes: RenderedSelectionBox[]
  openEnded?: boolean
}

export type DocumentArrowDirection = 'left' | 'right' | 'up' | 'down'
export type DocumentMoveGranularity =
  | 'character'
  | 'word'
  | 'visualLine'
  | 'document'
export type DocumentDeletionDirection = 'backspace' | 'delete'
export type DocumentDeletionGranularity = 'character' | 'word'

export type DocumentTargetMoveIntent =
  | {
      kind: 'text-caret'
      range: SourceRange
    }
  | {
      kind: 'visible-structure'
      range: SourceRange
      returnRange: SourceRange
      fromDirection: DocumentArrowDirection
      openEnded?: boolean
    }
  | {
      kind: 'provider-coarse'
      range: SourceRange
      returnRange: SourceRange
      fromDirection: DocumentArrowDirection
      openEnded?: boolean
    }
  | {
      kind: 'invisible-source'
      range: SourceRange
      returnRange: SourceRange
      fromDirection: DocumentArrowDirection
      openEnded?: boolean
    }
  | {
      kind: 'placeholder-anchor'
      range: SourceRange
      fromDirection?: DocumentArrowDirection
    }
