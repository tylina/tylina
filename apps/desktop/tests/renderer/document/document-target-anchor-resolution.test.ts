import { describe, expect, test, vi } from 'vitest'

import { resolveDocumentTargetAnchorBoxes } from '../../../../../packages/editor/src/document/document-target-anchor-resolution'
import {
  applyDocumentPlaceholderAnchorRange,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState,
  createWorkspaceProviderInput
} from '../../../../../packages/editor/src/editor/state'

describe('Document target anchor resolution', () => {
  test('keeps the last presented caret across an invisible placeholder chain', async () => {
    const source = 'Visible\n#speaker-note[Hidden]\nAfter'
    const initial = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }])
    const visibleRange = range(initial, 'Visible'.length)
    const visible = applySelectedRenderedPositions(
      applySelectedSourceRange(initial, visibleRange),
      [{ pageIndex: 0, x: 40, y: 50, height: 16, kind: 'text' }]
    )
    const firstAnchor = applyDocumentPlaceholderAnchorRange(
      visible,
      range(visible, source.indexOf('#speaker-note')),
      { pageCountMismatchDirection: 'down' }
    )
    const hiddenOffset = source.indexOf('Hidden') + 2
    const chainedAnchor = applyDocumentPlaceholderAnchorRange(
      firstAnchor,
      range(firstAnchor, hiddenOffset),
      { pageCountMismatchDirection: 'down' }
    )
    const hiddenRange = range(
      chainedAnchor,
      source.indexOf('#speaker-note'),
      source.indexOf('\nAfter')
    )
    const provider = {
      renderedPositionsForSourceOffset: vi.fn().mockResolvedValue([]),
      renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
    }

    await expect(resolveDocumentTargetAnchorBoxes({
      provider,
      workspace: createWorkspaceProviderInput(chainedAnchor.workspace),
      state: chainedAnchor,
      target: { kind: 'invisibleSource', range: hiddenRange },
      returnRange: range(chainedAnchor, hiddenOffset)
    })).resolves.toEqual([
      { pageIndex: 0, x: 40, y: 50, width: 2, height: 16 }
    ])
    expect(provider.renderedPositionsForSourceOffset).not.toHaveBeenCalled()
  })

  test('uses the currently presented caret while logical feedback remaps', async () => {
    const source = 'Visible\n#v(0.6em)\nAfter'
    const state = applyRenderedSvgPages(createInitialEditorState(source), [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }])
    const hiddenStart = source.indexOf('#v')
    const hiddenEnd = source.indexOf('\nAfter')
    const provider = {
      renderedPositionsForSourceOffset: vi.fn().mockResolvedValue([]),
      renderedSelectionBoxesForSourceRange: vi.fn().mockResolvedValue([])
    }

    await expect(resolveDocumentTargetAnchorBoxes({
      provider,
      workspace: createWorkspaceProviderInput(state.workspace),
      state,
      target: {
        kind: 'invisibleSource',
        range: range(state, hiddenStart, hiddenEnd)
      },
      returnRange: range(state, hiddenStart),
      presentedFeedback: {
        positions: [{
          pageIndex: 0,
          x: 120,
          y: 80,
          height: 18,
          kind: 'text'
        }],
        selectionBoxes: []
      }
    })).resolves.toEqual([
      { pageIndex: 0, x: 120, y: 80, width: 2, height: 18 }
    ])
    expect(provider.renderedPositionsForSourceOffset).not.toHaveBeenCalled()
  })
})

function range(state: ReturnType<typeof createInitialEditorState>, start: number, end = start) {
  const filePath = state.workspace.mainFilePath
  return {
    filePath,
    start: { path: filePath, offset: start, line: 0, column: start },
    end: { path: filePath, offset: end, line: 0, column: end }
  }
}
