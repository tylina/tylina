import { describe, expect, test, vi } from 'vitest'

import {
  TYLINA_RENDERED_EVENT,
  applyDocumentDragSelection,
  applyDocumentDoubleClickSelection,
  applyDocumentProviderMissPlaceholderAnchor,
  applyDocumentShiftClickSelection,
  applyDocumentCaretMove,
  applyDocumentStructureSelectionRange,
  applyDocumentTargetMoveIntent,
  applyDocumentSelectionMove,
  applyIncrementalSvgRenderResult,
  activateDocumentEditingSurface,
  activateSourceEditingSurface,
  applySourceEditorSelection,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  applySourceLensPreviewDraft,
  cancelSourceLensPreviewDraft,
  canApplyResolvedDocumentDragSelection,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedSelection,
  createCompileErrorSummary,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createDocumentCaretMoveTargetRange,
  createDocumentTargetMoveContext,
  createDocumentTargetMoveIntent,
  createSourceSelectionForRange,
  createSourceRangeForSelection,
  createPagePointFromClientPoint,
  createPageOverlayCaretBox,
  createPageOverlayPoint,
  createPageOverlaySelectionBox,
  createSourceLensOverlayAnchor,
  createRenderedSelectionBoxes,
  createRenderedHitForPagePoint,
  createInitialEditorState,
  createInitialLoadingEditorState,
  openEditorSourceFile,
  createRenderedEventDetail,
  createSelectedSourceText,
  createSelectedWorkspaceSourceText,
  createSourcePaneState,
  createSourcePaneSelectionScrollTop,
  createSourceRangeBetweenSourceRanges,
  createTestModeSnapshot,
  emitRenderedEvent,
  initialSource,
  markEditorCompileFailed,
  markEditorCompiling,
  applySelectionLadderExpansion,
  applySelectionLadderShrink,
  setEditorMode,
  shouldOpenDocumentSelectionLensOnEnter,
  shouldRenderDocumentSourceSelectionRange,
  switchEditorWorkspaceMainFile,
} from '../../../../src/renderer/src/editor/state'
import type { EditorState } from '../../../../src/renderer/src/editor/state'
import {
  createSourceRangeForOffsets
} from './helpers'

describe('desktop editor core rendering state', () => {
  test('keeps the default Typst fixture bilingual for Chinese and English render checks', () => {
    expect(initialSource).toContain('Tylina')
    expect(initialSource).toContain('Typst')
    expect(initialSource).toContain('中文')
    expect(initialSource).toContain('English')
    expect(initialSource).toContain('- 无序列表项')
    expect(initialSource).toContain('+ 有序列表项')
    expect(initialSource).toContain('#rect(fill: blue)[test]')
    expect(initialSource).toContain('Inline math $x + y$')
    expect(initialSource).toContain('#figure(')
    expect(initialSource).toContain('table(')
  })

  test('records provider rendered boxes for a selected coarse source range overlay', () => {
    const state = createInitialEditorState()
    const nextState = applySelectedRenderedSelectionBoxes(state, [
      { pageIndex: 0, x: 129.5, y: 96.25, width: 48, height: 13 }
    ])

    expect(nextState.selectedRenderedSelectionBoxes).toEqual([
      { pageIndex: 0, x: 129.5, y: 96.25, width: 48, height: 13 }
    ])
    expect(createTestModeSnapshot(nextState).selectedRenderedSelectionBoxes).toEqual([
      { pageIndex: 0, x: 129.5, y: 96.25, width: 48, height: 13 }
    ])
    expect(nextState.selectedRenderedPositions).toEqual([])
  })

  test('resolves rendered caret only for collapsed source ranges', () => {
    const source = 'Inline math $x + y$ continues.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Inline math x + y continues.</text></svg>'
      }
    ])
    const collapsed = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, source.indexOf('math'))
    )
    const coarse = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(
        rendered,
        source.indexOf('x + y'),
        source.indexOf('$ continues')
      )
    )

    expect(canResolveSelectedRenderedCaret(collapsed)).toBe(true)
    expect(canResolveSelectedRenderedSelection(collapsed)).toBe(false)
    expect(canResolveSelectedRenderedCaret(coarse)).toBe(false)
    expect(canResolveSelectedRenderedSelection(coarse)).toBe(true)
  })



})
