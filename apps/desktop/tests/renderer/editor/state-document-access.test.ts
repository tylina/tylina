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
} from '../../../src/renderer/src/editor/state'
import type { EditorState } from '../../../src/renderer/src/editor/state'
import {
  createSourceRangeForOffsets
} from './state-helpers'

describe('desktop editor document access state', () => {
  test('passes structure origin to provider so repeated movement can enter the next text leaf', () => {
    const source = `#figure(
  table(
    columns: 3,
    [项目], [English], [数值],
  ),
  caption: [中英文 table caption],
) <tbl:demo>
After.
`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>项目</text><text>English</text><text>数值</text><text>中英文 table caption</text><text>After.</text></svg>'
      }
    ])
    const structureStart = source.indexOf('#figure(')
    const structureEnd = source.indexOf('\nAfter.')
    const firstCellEnd = source.indexOf('项目') + '项目'.length
    const selected = applyDocumentStructureSelectionRange(
      rendered,
      createSourceRangeForOffsets(rendered, structureStart, structureEnd),
      {
        enteredByDirection: 'right',
        originKind: 'text-caret',
        originRange: createSourceRangeForOffsets(rendered, firstCellEnd)
      }
    )

    expect(createDocumentTargetMoveContext(selected, 'right')).toEqual({
      selectedStartOffset: structureStart,
      selectedEndOffset: structureEnd,
      originStartOffset: firstCellEnd,
      originEndOffset: firstCellEnd,
      direction: 'right'
    })
  })

  test('does not document-edit without a valid main-file source range', () => {
    const state = createInitialEditorState('Text.\n')

    expect(applyDocumentTextInput(state, 'x')).toBe(state)
    expect(applyDocumentBackspace(state)).toBe(state)
    expect(applyDocumentDelete(state)).toBe(state)
    expect(applyDocumentPaste(state, 'x')).toBe(state)
  })

  test('does not document-edit while Source mode owns keyboard input', () => {
    const source = 'Text.\n'
    const state = setEditorMode(
      applySelectedSourceRange(
        createInitialEditorState(source),
        createSourceRangeForOffsets(createInitialEditorState(source), source.indexOf('.'))
      ),
      'source'
    )

    expect(applyDocumentTextInput(state, 'x')).toBe(state)
    expect(applyDocumentBackspace(state)).toBe(state)
    expect(applyDocumentDelete(state)).toBe(state)
    expect(applyDocumentPaste(state, 'x')).toBe(state)
  })


})
