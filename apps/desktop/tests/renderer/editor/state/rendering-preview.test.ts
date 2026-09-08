import { describe, expect, test, vi } from 'vitest'

import {
  TYLINA_RENDERED_EVENT,
  applyDocumentDragSelection,
  applyDocumentDoubleClickSelection,
  applyDocumentEmptySourcePlaceholderAnchor,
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
  switchEditorWorkspaceMainFile,
} from '../../../../../../packages/editor/src/editor/state'
import type { EditorState } from '../../../../../../packages/editor/src/editor/state'

describe('desktop editor preview rendering state', () => {
  test('starts as an explicit scaffold preview rather than a real Typst preview', () => {
    const state = createInitialEditorState()

    expect(state.compileStatus).toBe('scaffold')
    expect(state.preview.kind).toBe('scaffold')
    expect(state.workspace.mainFilePath).toBe('/untitled/main.typ')
    expect(createTestModeSnapshot(state)).toEqual({
      activeMode: 'document',
      activeEditingSurface: 'document',
      compileStatus: 'scaffold',
      compileError: null,
      previewKind: 'scaffold',
      compileInputVariant: 'canonical',
      renderGeneration: 1,
      sourceRevision: 0,
      previewRenderGeneration: 1,
      previewSourceRevision: 0,
      selectedSourceRange: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: [],
      documentTargetKind: null,
      documentTargetAnchorBoxes: [],
      documentAnchorPageCountRecovery: null,
      documentStructureSelectionReturnTarget: null,
      mainFilePath: '/untitled/main.typ',
      mainSourceLength: state.workspace.files[state.workspace.mainFilePath].contents.length,
      pageMetadata: [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          pageOffset: { x: 0, y: 0 }
        }
      ]
    })
  })

  test('starts runtime provider-backed sessions in first render pending without a fake document', () => {
    const state = createInitialLoadingEditorState()

    expect(state.compileStatus).toBe('first-render-pending')
    expect(state.preview.kind).toBe('loading')
    expect(state.preview.svgPages).toEqual([])
    expect(createTestModeSnapshot(state)).toEqual({
      activeMode: 'document',
      activeEditingSurface: 'document',
      compileStatus: 'first-render-pending',
      compileError: null,
      previewKind: 'loading',
      compileInputVariant: 'canonical',
      renderGeneration: 0,
      sourceRevision: 0,
      previewRenderGeneration: 0,
      previewSourceRevision: 0,
      selectedSourceRange: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: [],
      documentTargetKind: null,
      documentTargetAnchorBoxes: [],
      documentAnchorPageCountRecovery: null,
      documentStructureSelectionReturnTarget: null,
      mainFilePath: '/untitled/main.typ',
      mainSourceLength: state.workspace.files[state.workspace.mainFilePath].contents.length,
      pageMetadata: []
    })
  })

  test('keeps first render compile requests in the first render pending state', () => {
    const state = createInitialLoadingEditorState()
    const compiling = markEditorCompiling(state)

    expect(compiling.compileStatus).toBe('first-render-pending')
    expect(compiling.compileError).toBeNull()
    expect(compiling.preview.kind).toBe('loading')
    expect(compiling.preview.svgPages).toEqual([])
  })

  test('marks first render failures as an empty error state without scaffold fallback', () => {
    const state = createInitialLoadingEditorState()
    const failed = markEditorCompileFailed(state, 'missing package')

    expect(failed.compileStatus).toBe('first-render-failed')
    expect(failed.compileError).toBe('missing package')
    expect(failed.preview.kind).toBe('loading')
    expect(failed.preview.svgPages).toEqual([])
    expect(createTestModeSnapshot(failed)).toMatchObject({
      compileStatus: 'first-render-failed',
      compileError: 'missing package',
      previewKind: 'loading',
      pageMetadata: []
    })
  })


  test('applies real SVG pages as a Typst preview render', () => {
    const state = createInitialEditorState()
    const nextState = applyRenderedSvgPages(state, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])

    expect(nextState.compileStatus).toBe('success')
    expect(nextState.preview.kind).toBe('typst')
    expect(nextState.preview.svgPages).toHaveLength(1)
    expect(createTestModeSnapshot(nextState)).toMatchObject({
      compileError: null,
      previewKind: 'typst',
      renderGeneration: 2,
      sourceRevision: 0,
      pageMetadata: [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          pageOffset: { x: 0, y: 0 }
        }
      ]
    })
  })

  test('preserves incremental SVG page offsets in the preview state and render snapshot', () => {
    const state = createInitialEditorState()
    const nextState = applyIncrementalSvgRenderResult(state, {
      sourceRevision: state.workspace.sourceRevision,
      pages: [
        {
          pageIndex: 0,
          pageSize: { width: 200, height: 100 },
          pageOffset: { x: 0, y: 0 }
        },
        {
          pageIndex: 1,
          pageSize: { width: 180, height: 120 },
          pageOffset: { x: 10, y: 105 }
        }
      ]
    })

    expect(nextState.preview.svgPages.map((page) => page.pageOffset)).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 105 }
    ])
    expect(createTestModeSnapshot(nextState).pageMetadata).toEqual([
      {
        pageIndex: 0,
        pageSize: { width: 200, height: 100 },
        pageOffset: { x: 0, y: 0 }
      },
      {
        pageIndex: 1,
        pageSize: { width: 180, height: 120 },
        pageOffset: { x: 10, y: 105 }
      }
    ])
  })

  test('reuses unchanged rendered SVG page objects across successful renders', () => {
    const firstPage = {
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>page 1</text></svg>'
    }
    const secondPage = {
      pageIndex: 1,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>page 2</text></svg>'
    }
    const rendered = applyRenderedSvgPages(createInitialEditorState(), [firstPage, secondPage])

    const nextState = applyRenderedSvgPages(rendered, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: firstPage.svg
      },
      {
        pageIndex: 1,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>page 2 edited</text></svg>'
      }
    ])

    expect(nextState.preview.svgPages[0]).toBe(rendered.preview.svgPages[0])
    expect(nextState.preview.svgPages[1]).not.toBe(rendered.preview.svgPages[1])
    expect(nextState.preview.svgPages[1]?.svg).toContain('page 2 edited')
  })


})
