import type {
  DocumentAnchorPreviewPatch,
  DocumentCompositionPreviewPatch,
  PendingSourcePatch,
  SourceLensPreviewPatch
} from './types'

type CompileOnlyPreviewPatch =
  | SourceLensPreviewPatch
  | DocumentCompositionPreviewPatch
  | DocumentAnchorPreviewPatch

export function isSourceLensPreviewPatch(
  pendingSourcePatch: PendingSourcePatch | null
): pendingSourcePatch is SourceLensPreviewPatch {
  return pendingSourcePatch?.kind === 'source-lens-preview'
}

export function isDocumentCompositionPreviewPatch(
  pendingSourcePatch: PendingSourcePatch | null
): pendingSourcePatch is DocumentCompositionPreviewPatch {
  return pendingSourcePatch?.kind === 'document-composition-preview'
}

export function isDocumentAnchorPreviewPatch(
  pendingSourcePatch: PendingSourcePatch | null
): pendingSourcePatch is DocumentAnchorPreviewPatch {
  return pendingSourcePatch?.kind === 'document-anchor-preview'
}

export function isCompileOnlyPreviewPatch(
  pendingSourcePatch: PendingSourcePatch | null
): pendingSourcePatch is CompileOnlyPreviewPatch {
  return (
    isSourceLensPreviewPatch(pendingSourcePatch) ||
    isDocumentCompositionPreviewPatch(pendingSourcePatch) ||
    isDocumentAnchorPreviewPatch(pendingSourcePatch)
  )
}
