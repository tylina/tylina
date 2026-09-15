import type { RenderedSvgPage } from '@tylina/editor-host/document-intelligence'

import {
  applyDocumentTargetMoveIntent,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createDocumentTargetMoveIntent,
  createInitialEditorState,
  type EditorState
} from '../../src/editor/state'

import { createSourceRangeForOffsets } from './model/helpers'

export function createInvisibleTargetState(
  source: string,
  start: number,
  end: number,
  pages: RenderedSvgPage[]
): EditorState {
  return createTargetState(source, start, end, pages, 'invisibleSource')
}

export function createProviderCoarseTargetState(
  source: string,
  start: number,
  end: number,
  pages: RenderedSvgPage[]
): EditorState {
  return createTargetState(source, start, end, pages, 'providerCoarse')
}

function createTargetState(
  source: string,
  start: number,
  end: number,
  pages: RenderedSvgPage[],
  kind: 'invisibleSource' | 'providerCoarse'
): EditorState {
  const rendered = applyRenderedSvgPages(createInitialEditorState(source), pages)
  const candidateRange = createSourceRangeForOffsets(rendered, start)
  const selected = applySelectedRenderedPositions(
    applySelectedSourceRange(rendered, candidateRange),
    [{ pageIndex: 0, x: 72, y: 100, height: 16, kind: 'text' }]
  )
  const target = kind === 'providerCoarse'
    ? {
        kind,
        range: createSourceRangeForOffsets(rendered, start, end),
        openEnded: true
      } as const
    : {
        kind,
        range: createSourceRangeForOffsets(rendered, start, end)
      } as const
  const targeted = applyDocumentTargetMoveIntent(
    selected,
    createDocumentTargetMoveIntent({ candidateRange, direction: 'right', target })
  )
  if (!targeted) {
    throw new Error(`Expected ${kind} target state`)
  }
  return targeted
}
