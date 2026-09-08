import type { DocumentTarget, WorkspaceState } from '@tylina/document-intelligence'

import type { RenderedPosition, TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  measureDocumentFeedbackQuery,
  type DocumentFeedbackPerformanceObserver
} from './document-feedback-performance'

export type DocumentCollapsedSourceFeedbackProvider = Pick<
  TylinaApi['documentIntelligence'],
  'documentTargetForSourceOffset' | 'renderedPositionsForSourceOffset'
>

export interface DocumentCollapsedSourceFeedbackTargetHint {
  workspaceRootPath: string
  sourceRevision: number
  filePath: string
  offset: number
  target: DocumentTarget
}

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
  renderedWorkspace = workspace,
  filePath,
  offset,
  renderedOffset = offset,
  targetHint,
  performanceObserver,
  signal
}: {
  documentIntelligence: DocumentCollapsedSourceFeedbackProvider
  workspace: WorkspaceState
  renderedWorkspace?: WorkspaceState
  filePath: string
  offset: number
  renderedOffset?: number
  targetHint?: DocumentCollapsedSourceFeedbackTargetHint | null
  performanceObserver?: DocumentFeedbackPerformanceObserver
  signal?: AbortSignal
}): Promise<DocumentCollapsedSourceFeedback> {
  signal?.throwIfAborted()
  const target = matchesDocumentFeedbackTargetHint(
    targetHint,
    workspace,
    filePath,
    offset
  )
    ? targetHint.target
    : await measureDocumentFeedbackQuery(
        performanceObserver,
        'target-query',
        () => documentIntelligence.documentTargetForSourceOffset({
          workspace,
          filePath,
          offset
        })
      )
  signal?.throwIfAborted()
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
      workspace: renderedWorkspace,
      filePath,
      offset: renderedOffset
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

function matchesDocumentFeedbackTargetHint(
  hint: DocumentCollapsedSourceFeedbackTargetHint | null | undefined,
  workspace: WorkspaceState,
  filePath: string,
  offset: number
): hint is DocumentCollapsedSourceFeedbackTargetHint {
  return Boolean(
    hint &&
    hint.workspaceRootPath === workspace.rootPath &&
    hint.sourceRevision === workspace.sourceRevision &&
    hint.filePath === filePath &&
    hint.offset === offset &&
    hint.target.kind === 'text' &&
    hint.target.range.filePath === filePath &&
    hint.target.range.start.offset === offset &&
    hint.target.range.end.offset === offset
  )
}
