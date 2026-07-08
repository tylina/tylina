import { describe, expect, test, vi } from 'vitest'

import {
  TYLINA_RENDERED_EVENT,
  SOURCE_LENS_PREVIEW_DEBOUNCE_MS,
  applyDocumentBackspace,
  applyDocumentCompositionCancel,
  applyDocumentCompositionCommit,
  applyDocumentCompositionPreview,
  applyDocumentCut,
  applyDocumentDelete,
  applyDocumentDragSelection,
  applyDocumentDoubleClickSelection,
  applyDocumentInsertLineBelow,
  applyDocumentProviderMissPlaceholderAnchor,
  applyDocumentShiftClickSelection,
  applyDocumentCaretMove,
  applyDocumentStructureSelectionRange,
  applyDocumentTargetMoveIntent,
  applyDocumentSelectionMove,
  applyIncrementalSvgRenderResult,
  applyDocumentPaste,
  applyDocumentTextInput,
  activateDocumentEditingSurface,
  activateSourceEditingSurface,
  applySourceEditorSelection,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  applySourceLensPreviewDraft,
  cancelSourceLensPreviewDraft,
  applyEditorHistoryRedo,
  applyEditorHistoryUndo,
  canApplyResolvedDocumentDragSelection,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedSelection,
  commitSourceLensPreviewDraft,
  createCompileErrorSummary,
  createEditorCompileDelayMs,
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
  updateEditorSource,
  updateEditorSourceFile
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

  test('renders IME preedit as a rollback-only document composition preview draft', () => {
    const source = '中文光标。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文光标。</text></svg>'
      }
    ])
    const offset = source.indexOf('光标')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 90, y: 96, height: 14, kind: 'text' }]
    )

    const preedit = applyDocumentCompositionPreview(selected, 'ni')
    const preeditSource = '中文ni光标。\n'
    const compileWorkspace = createEditorCompileWorkspace(preedit)

    expect(preedit.source).toBe(preeditSource)
    expect(preedit.workspace.files[preedit.workspace.mainFilePath]?.contents).toBe(source)
    expect(preedit.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(preedit.history.undoStack).toHaveLength(0)
    expect(preedit.pendingSourcePatch).toMatchObject({
      kind: 'document-composition-preview',
      originalSource: source,
      draftSource: preeditSource,
      sourceRange: createSourceRangeForOffsets(selected, offset),
      selectedSourceRange: createSourceRangeForOffsets(preedit, offset + 'ni'.length)
    })
    expect(preedit.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(preedit, offset + 'ni'.length)
    )
    expect(compileWorkspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(
      preeditSource
    )

    const previewed = applyRenderedSvgPages(preedit, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文ni光标。</text></svg>'
      }
    ])

    expect(previewed.source).toBe(preeditSource)
    expect(previewed.workspace.files[previewed.workspace.mainFilePath]?.contents).toBe(source)
    expect(previewed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(previewed.history.undoStack).toHaveLength(0)
    expect(previewed.pendingSourcePatch).toMatchObject({
      kind: 'document-composition-preview',
      draftSource: preeditSource
    })
    expect(previewed.preview.snapshot.sourceRevision).toBe(
      rendered.workspace.sourceRevision + 1
    )
  })


})
