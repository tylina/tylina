import type { SourceRange } from '@tylina/document-intelligence'

import { isCollapsedSourceRange, isSameSourceRange } from '../source-range'
import type { EditorState } from '../types'
import { createEditorCompileWorkspace } from './compile'
import { isDocumentEditingSurfaceActive } from './document-editing'

export type DocumentFeedbackKind =
  | 'text-caret'
  | 'visible-selection'
  | 'invisible-source'
  | 'provider-coarse'
  | 'placeholder-anchor'
  | 'source-lens'

export type DocumentFeedbackProjection =
  | 'current'
  | 'pending'
  | 'last-known'
  | 'not-required'

export type DocumentFeedbackInspection =
  | { status: 'inactive' }
  | { status: 'unowned'; issues: string[] }
  | { status: 'conflict'; issues: string[] }
  | {
      status: 'owned'
      feedback: {
        kind: DocumentFeedbackKind
        range: SourceRange
        projection: DocumentFeedbackProjection
      }
    }

export function inspectDocumentFeedbackInvariant(
  state: EditorState,
  { sourceLensActive = Boolean(state.sourceLensPreview) }: {
    sourceLensActive?: boolean
  } = {}
): DocumentFeedbackInspection {
  if (!isDocumentEditingSurfaceActive(state)) return { status: 'inactive' }

  const issues: string[] = []
  const range = state.selectedSourceRange
  const specialOwners = [
    sourceLensActive ? 'source-lens' : null,
    state.documentInvisibleSourceTarget ? 'invisible-source' : null,
    state.documentProviderCoarseTarget ? 'provider-coarse' : null,
    state.documentAnchor ? 'placeholder-anchor' : null
  ].filter((kind): kind is Exclude<DocumentFeedbackKind, 'text-caret' | 'visible-selection'> =>
    kind !== null)

  if (!range) {
    if (specialOwners.length > 0 || hasRenderedFeedback(state)) {
      issues.push('feedback exists without a canonical source selection')
      return { status: 'conflict', issues }
    }
    return {
      status: 'unowned',
      issues: ['active Document has no canonical source selection']
    }
  }

  if (specialOwners.length > 1) {
    issues.push(`multiple feedback owners: ${specialOwners.join(', ')}`)
  }
  if (state.selectedRenderedPositions.length > 0 &&
      state.selectedRenderedSelectionBoxes.length > 0) {
    issues.push('caret positions and selection boxes are both active')
  }

  const kind: DocumentFeedbackKind = specialOwners.length > 0
    ? specialOwners[0]
    : isCollapsedSourceRange(range)
      ? 'text-caret'
      : 'visible-selection'
  if ((kind === 'text-caret' || kind === 'placeholder-anchor') &&
      state.selectedRenderedSelectionBoxes.length > 0) {
    issues.push(`${kind} cannot own rendered selection boxes`)
  }
  if (kind === 'visible-selection' && state.selectedRenderedPositions.length > 0) {
    issues.push('visible selection cannot own rendered caret positions')
  }
  if ((kind === 'invisible-source' || kind === 'provider-coarse') &&
      hasRenderedFeedback(state)) {
    issues.push(`${kind} must keep its geometry in provider-owned anchor boxes`)
  }

  const ownerRange = readSpecialOwnerRange(state, kind)
  if (ownerRange && !isSameSourceRange(ownerRange, range)) {
    issues.push(`${kind} range does not match the canonical source selection`)
  }
  if (issues.length > 0) return { status: 'conflict', issues }

  return {
    status: 'owned',
    feedback: {
      kind,
      range,
      projection: resolveProjection(state, kind)
    }
  }
}

export function assertDocumentFeedbackInvariant(
  state: EditorState,
  options?: { sourceLensActive?: boolean }
): void {
  const inspection = inspectDocumentFeedbackInvariant(state, options)
  if (inspection.status === 'inactive' || inspection.status === 'owned') return
  throw new Error(`Document feedback invariant failed: ${inspection.issues.join('; ')}`)
}

export function hasActiveDocumentFeedback(state: EditorState): boolean {
  return (
    state.selectedRenderedPositions.length > 0 ||
    state.selectedRenderedSelectionBoxes.length > 0 ||
    state.documentInvisibleSourceTarget !== null ||
    state.documentProviderCoarseTarget !== null ||
    state.documentAnchor !== null
  )
}

function resolveProjection(
  state: EditorState,
  kind: DocumentFeedbackKind
): DocumentFeedbackProjection {
  if (
    kind === 'invisible-source' ||
    kind === 'provider-coarse' ||
    kind === 'source-lens'
  ) return 'not-required'

  const hasExpectedGeometry = kind === 'visible-selection'
    ? state.selectedRenderedSelectionBoxes.length > 0
    : state.selectedRenderedPositions.length > 0
  if (hasCurrentMappingArtifact(state) && hasExpectedGeometry) return 'current'
  return hasExpectedGeometry ? 'last-known' : 'pending'
}

function hasCurrentMappingArtifact(state: EditorState): boolean {
  if (state.preview.kind !== 'typst' || state.compileStatus !== 'success') return false
  const workspace = createEditorCompileWorkspace(state)
  return (
    state.preview.snapshot.sourceRevision === workspace.sourceRevision &&
    state.preview.snapshot.renderGeneration === workspace.renderGeneration
  )
}

function readSpecialOwnerRange(
  state: EditorState,
  kind: DocumentFeedbackKind
): SourceRange | null {
  if (kind === 'invisible-source') return state.documentInvisibleSourceTarget?.range ?? null
  if (kind === 'provider-coarse') return state.documentProviderCoarseTarget?.range ?? null
  if (kind === 'placeholder-anchor') return state.documentAnchor?.selectedSourceRange ?? null
  if (kind === 'source-lens') return state.sourceLensPreview?.sourceRange ?? null
  return null
}

function hasRenderedFeedback(state: EditorState): boolean {
  return (
    state.selectedRenderedPositions.length > 0 ||
    state.selectedRenderedSelectionBoxes.length > 0
  )
}
