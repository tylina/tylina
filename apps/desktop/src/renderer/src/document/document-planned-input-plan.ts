import type {
  DocumentProgressiveInputKind,
  SourceEditPlan
} from '@tylina/document-intelligence'

export function resolvePlannedReplacementRange({
  plan,
  requestedWorkspaceSource,
  ownedStartOffset,
  requestedOwnedSource,
  currentOwnedSource
}: {
  plan: SourceEditPlan
  requestedWorkspaceSource: string
  ownedStartOffset: number
  requestedOwnedSource: string
  currentOwnedSource: string
}): {
  startOffset: number
  endOffset: number
  expectedSource: string
} | null {
  const ownedEndOffset = ownedStartOffset + requestedOwnedSource.length
  const startOffset = plan.replaceStartOffset ?? ownedStartOffset
  const endOffset = plan.replaceEndOffset ?? ownedEndOffset
  if (
    !Number.isSafeInteger(startOffset) ||
    !Number.isSafeInteger(endOffset) ||
    startOffset < 0 ||
    endOffset < startOffset ||
    startOffset > ownedStartOffset ||
    endOffset < ownedEndOffset ||
    endOffset > requestedWorkspaceSource.length ||
    requestedWorkspaceSource.slice(ownedStartOffset, ownedEndOffset) !==
      requestedOwnedSource
  ) {
    return null
  }
  return {
    startOffset,
    endOffset,
    expectedSource:
      requestedWorkspaceSource.slice(startOffset, ownedStartOffset) +
      currentOwnedSource +
      requestedWorkspaceSource.slice(ownedEndOffset, endOffset)
  }
}

export function isInlineMarkupProgressiveInput(
  kind: DocumentProgressiveInputKind
): boolean {
  return kind === 'strong' || kind === 'emph' || kind === 'raw'
}
