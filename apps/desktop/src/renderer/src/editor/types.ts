import type {
  HistoryState,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'
import type { RenderedPosition } from '../../../shared/document-intelligence'
import type { RenderedSelectionBox } from './rendered-overlay'
import type { PreviewState } from './preview-state'

export type Mode = 'document' | 'source' | 'split'
export type EditingSurface = 'document' | 'source'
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
  source: string
  activeSourceFilePath: string
  workspace: WorkspaceState
  history: HistoryState
  pendingSourcePatch: PendingSourcePatch | null
  compileStatus: CompileStatus
  compileError: string | null
  selectedSourceRange: SourceRange | null
  selectionLadderStack: SourceRange[]
  documentStructureSelectionReturnTarget: DocumentStructureSelectionReturnTarget | null
  documentInvisibleSourceTarget: DocumentInvisibleSourceTarget | null
  documentProviderCoarseTarget: DocumentProviderCoarseTarget | null
  documentSelectionAnchorOffset: number | null
  documentSelectionFocusOffset: number | null
  selectedRenderedPositions: RenderedPosition[]
  selectedRenderedSelectionBoxes: RenderedSelectionBox[]
  preview: PreviewState
}

export interface PendingDocumentSourcePatch {
  kind?: 'document-draft'
  selectedSourceRange: SourceRange | null
  historyGroup?: string
}

export interface SourceLensPreviewPatch {
  kind: 'source-lens-preview'
  filePath: string
  originalSource: string
  draftSource: string
  sourceRange: SourceRange
  selectedSourceRange: SourceRange | null
  originalPreview: PreviewState
  originalRenderGeneration: number
  originalCompileStatus: CompileStatus
  originalSelectedRenderedPositions: RenderedPosition[]
  originalSelectedRenderedSelectionBoxes: RenderedSelectionBox[]
}

export interface DocumentCompositionPreviewPatch {
  kind: 'document-composition-preview'
  originalSource: string
  draftSource: string
  sourceRange: SourceRange
  selectedSourceRange: SourceRange | null
  originalPreview: PreviewState
  originalRenderGeneration: number
  originalCompileStatus: CompileStatus
  originalSelectedRenderedPositions: RenderedPosition[]
  originalSelectedRenderedSelectionBoxes: RenderedSelectionBox[]
}

export interface DocumentAnchorPreviewPatch {
  kind: 'document-anchor-preview'
  selectedSourceRange: SourceRange
  anchorSource: string
  historyGroup?: string
}

export type DocumentStructureSelectionOriginKind =
  | 'text-caret'
  | 'placeholder-anchor'
  | 'source-range'

export interface DocumentStructureSelectionReturnTarget {
  enteredByDirection: DocumentArrowDirection
  originRange: SourceRange
  originKind: DocumentStructureSelectionOriginKind
}

export interface DocumentInvisibleSourceTarget {
  enteredByDirection: DocumentArrowDirection
  range: SourceRange
  returnRange: SourceRange
  anchorBoxes: RenderedSelectionBox[]
}

export interface DocumentProviderCoarseTarget {
  enteredByDirection: DocumentArrowDirection
  range: SourceRange
  returnRange: SourceRange
  anchorBoxes: RenderedSelectionBox[]
}

export type PendingSourcePatch =
  | PendingDocumentSourcePatch
  | SourceLensPreviewPatch
  | DocumentCompositionPreviewPatch
  | DocumentAnchorPreviewPatch

export type DocumentArrowDirection = 'left' | 'right' | 'up' | 'down'
export type DocumentMoveGranularity = 'character' | 'word'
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
    }
  | {
      kind: 'provider-coarse'
      range: SourceRange
      returnRange: SourceRange
      fromDirection: DocumentArrowDirection
    }
  | {
      kind: 'invisible-source'
      range: SourceRange
      returnRange: SourceRange
      fromDirection: DocumentArrowDirection
    }
  | {
      kind: 'placeholder-anchor'
      range: SourceRange
    }
