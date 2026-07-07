import type { DocumentTarget, WorkspaceState } from '@tylina/document-intelligence'

import type { RenderedPosition, TylinaApi } from '../../shared/document-intelligence'

export type DocumentCollapsedSourceFeedbackProvider = Pick<
  TylinaApi['documentIntelligence'],
  'documentTargetForSourceOffset' | 'renderedPositionsForSourceOffset'
>

export type DocumentCollapsedSourceFeedback =
  | {
      kind: 'positions'
      positions: RenderedPosition[]
    }
  | {
      kind: 'target'
      target: DocumentTarget | null
    }

export async function resolveDocumentCollapsedSourceFeedback({
  documentIntelligence,
  workspace,
  filePath,
  offset
}: {
  documentIntelligence: DocumentCollapsedSourceFeedbackProvider
  workspace: WorkspaceState
  filePath: string
  offset: number
}): Promise<DocumentCollapsedSourceFeedback> {
  const target = await documentIntelligence.documentTargetForSourceOffset({
    workspace,
    filePath,
    offset
  })
  if (!target || target.kind !== 'text') {
    return {
      kind: 'target',
      target
    }
  }

  const positions = await documentIntelligence.renderedPositionsForSourceOffset({
    workspace,
    filePath,
    offset
  })
  const textPositions = positions.filter((position) => position.kind === 'text')
  if (textPositions.length > 0) {
    return {
      kind: 'positions',
      positions: textPositions
    }
  }

  return {
    kind: 'target',
    target: null
  }
}
