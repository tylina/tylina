import type {
  SourceCommandPlan,
  WorkspaceState
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  validateDocumentSourceCommandCandidate
} from '../editor/source-repository/document-source-candidate'

type OpenEndedExitProvider = Pick<
  TylinaApi['documentIntelligence'],
  'prepareSourceEdit' | 'validateWorkspace'
>

export type DocumentOpenEndedExitPlan =
  | { kind: 'unchanged' }
  | { kind: 'apply'; plan: SourceCommandPlan }
  | { kind: 'rejected' }

export async function prepareDocumentOpenEndedExit({
  provider,
  workspace,
  filePath,
  source,
  startOffset,
  endOffset
}: {
  provider: OpenEndedExitProvider
  workspace: WorkspaceState
  filePath: string
  source: string
  startOffset: number
  endOffset: number
}): Promise<DocumentOpenEndedExitPlan> {
  const replacement = source.slice(startOffset, endOffset)
  const sourceEditPlan = await provider.prepareSourceEdit({
    workspace,
    filePath,
    startOffset,
    endOffset,
    replacement
  })
  if (sourceEditPlan.replacement === replacement) return { kind: 'unchanged' }

  const replaceStartOffset = sourceEditPlan.replaceStartOffset ?? startOffset
  const replaceEndOffset = sourceEditPlan.replaceEndOffset ?? endOffset
  if (replaceStartOffset > startOffset || replaceEndOffset < endOffset) {
    return { kind: 'rejected' }
  }
  const selectionOffset = replaceStartOffset + (
    sourceEditPlan.selectionOffset ?? sourceEditPlan.replacement.length
  )
  const plan: SourceCommandPlan = {
    edits: [{
      startOffset: replaceStartOffset,
      endOffset: replaceEndOffset,
      replacement: sourceEditPlan.replacement
    }],
    selectionStartOffset: selectionOffset,
    selectionEndOffset: selectionOffset
  }
  const candidate = await validateDocumentSourceCommandCandidate({
    provider,
    workspace,
    filePath,
    expectedSource: source,
    plan
  })
  return candidate ? { kind: 'apply', plan } : { kind: 'rejected' }
}
