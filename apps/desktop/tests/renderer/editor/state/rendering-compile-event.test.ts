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

describe('desktop editor compile and rendered event state', () => {
  test('marks async Typst compile lifecycle without discarding the current preview', () => {
    const state = applyRenderedSvgPages(createInitialEditorState(), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])
    const failed = markEditorCompileFailed(state, 'unclosed delimiter')
    const compiling = markEditorCompiling(failed)

    expect(failed.compileStatus).toBe('failed')
    expect(failed.compileError).toBe('unclosed delimiter')
    expect(failed.preview).toBe(state.preview)
    expect(createTestModeSnapshot(failed)).toMatchObject({
      compileStatus: 'failed',
      compileError: 'unclosed delimiter',
      previewKind: 'typst'
    })

    expect(compiling.compileStatus).toBe('compiling')
    expect(compiling.compileError).toBeNull()
    expect(compiling.preview).toBe(state.preview)
  })

  test('summarizes compile errors without Electron IPC wrapper text', () => {
    expect(
      createCompileErrorSummary(
        new Error(
          "Error invoking remote method 'tylina:document-intelligence:compile-to-svg-pages': Error: Tinymist sidecar exited with code 1\nfailed to compile Typst source: unclosed delimiter"
        )
      )
    ).toBe('failed to compile Typst source: unclosed delimiter')

    expect(createCompileErrorSummary(new Error('unclosed delimiter'))).toBe(
      'unclosed delimiter'
    )

    expect(
      createCompileErrorSummary(
        new Error(
          "Error invoking remote method 'tylina:document-intelligence:compile-to-svg-pages': Error: failed to compile Typst source: the character `\\\\` is not valid in code"
        )
      )
    ).toBe('failed to compile Typst source: the character `\\\\` is not valid in code')
  })

  test('rendered event detail exposes stable test-mode state without source text', () => {
    const detail = createRenderedEventDetail(createInitialEditorState())

    expect(detail).toEqual({
      activeMode: 'document',
      activeEditingSurface: 'document',
      compileStatus: 'scaffold',
      compileError: null,
      previewKind: 'scaffold',
      renderGeneration: 1,
      sourceRevision: 0,
      selectedSourceRange: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: [],
      mainFilePath: '/untitled/main.typ',
      pageMetadata: [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          pageOffset: { x: 0, y: 0 }
        }
      ]
    })
    expect(JSON.stringify(detail)).not.toContain('This is the desktop-first scaffold')
  })

  test('emits the stable rendered event name with the rendered detail', () => {
    const dispatchEvent = vi.fn()
    const detail = createRenderedEventDetail(createInitialEditorState())

    emitRenderedEvent({ dispatchEvent }, detail)

    expect(dispatchEvent).toHaveBeenCalledTimes(1)
    expect(dispatchEvent.mock.calls[0]?.[0]).toMatchObject({
      type: TYLINA_RENDERED_EVENT,
      detail
    })
  })
})
