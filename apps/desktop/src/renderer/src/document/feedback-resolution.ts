import type { DocumentTarget, WorkspaceState } from '@tylina/document-intelligence'

import type { RenderedPosition, TylinaApi } from '../../../shared/document-intelligence'
import {
  measureDocumentFeedbackQuery,
  type DocumentFeedbackPerformanceObserver
} from './document-feedback-performance'

export type DocumentCollapsedSourceFeedbackProvider = Pick<
  TylinaApi['documentIntelligence'],
  'documentTargetForSourceOffset' | 'renderedPositionsForSourceOffset'
>

export type DocumentCollapsedSourceFeedback =
  | {
      kind: 'positions'
      positions: RenderedPosition[]
      target: DocumentTarget
    }
  | {
      kind: 'target'
      target: DocumentTarget | null
    }

export async function resolveDocumentCollapsedSourceFeedback({
  documentIntelligence,
  workspace,
  filePath,
  offset,
  performanceObserver
}: {
  documentIntelligence: DocumentCollapsedSourceFeedbackProvider
  workspace: WorkspaceState
  filePath: string
  offset: number
  performanceObserver?: DocumentFeedbackPerformanceObserver
}): Promise<DocumentCollapsedSourceFeedback> {
  const target = await measureDocumentFeedbackQuery(
    performanceObserver,
    'target-query',
    () => documentIntelligence.documentTargetForSourceOffset({
      workspace,
      filePath,
      offset
    })
  )
  if (!target || target.kind !== 'text') {
    return {
      kind: 'target',
      target
    }
  }

  const positions = await measureDocumentFeedbackQuery(
    performanceObserver,
    'positions-query',
    () => documentIntelligence.renderedPositionsForSourceOffset({
      workspace,
      filePath,
      offset
    })
  )
  const textPositions = positions.filter((position) => position.kind === 'text')
  if (textPositions.length > 0) {
    return {
      kind: 'positions',
      positions: textPositions,
      target
    }
  }

  return {
    kind: 'target',
    target
  }
}
