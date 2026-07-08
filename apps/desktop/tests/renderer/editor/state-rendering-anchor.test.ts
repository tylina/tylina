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

describe('desktop editor anchor rendering state', () => {
  test('keeps bilingual source lens anchors inside the page near right and lower edges', () => {
    const source = '右侧中文 English label.\n底部中文 English label.\n'
    const rendered = createInitialEditorState(source)
    const rightStart = source.indexOf('右侧中文')
    const lowerStart = source.indexOf('底部中文')
    const rightRange = createSourceRangeForOffsets(
      rendered,
      rightStart,
      source.indexOf(' label.')
    )
    const lowerRange = createSourceRangeForOffsets(
      rendered,
      lowerStart,
      source.lastIndexOf(' label.')
    )
    const rightEdgeAnchor = createSourceLensOverlayAnchor({
      box: { pageIndex: 0, x: 170, y: 40, width: 20, height: 12 },
      pageSize: { width: 200, height: 100 }
    })
    const lowerEdgeAnchor = createSourceLensOverlayAnchor({
      box: { pageIndex: 0, x: 20, y: 96, width: 60, height: 12 },
      pageSize: { width: 200, height: 100 }
    })

    expect(
      createSelectedSourceText({
        source,
        mainFilePath: rendered.workspace.mainFilePath,
        selectedSourceRange: rightRange
      })
    ).toBe('右侧中文 English')
    expect(
      createSelectedSourceText({
        source,
        mainFilePath: rendered.workspace.mainFilePath,
        selectedSourceRange: lowerRange
      })
    ).toBe('底部中文 English')
    expect(rightEdgeAnchor.leftPercent).toBe(85)
    expect(rightEdgeAnchor.horizontalPlacement).toBe('left')
    expect(rightEdgeAnchor.verticalPlacement).toBe('below')
    expect(lowerEdgeAnchor.leftPercent).toBe(40)
    expect(lowerEdgeAnchor.topPercent).toBeCloseTo(84)
    expect(lowerEdgeAnchor.horizontalPlacement).toBe('right')
    expect(lowerEdgeAnchor.verticalPlacement).toBe('above')
  })

  test('uses a preview-only anchor for a blank paragraph created by Enter', () => {
    const source = 'Alpha\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const paragraphEnd = source.indexOf('\n')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, paragraphEnd)
    )

    const blankParagraphDraft = applyDocumentTextInput(selected, '\n')
    const compileWorkspace = createEditorCompileWorkspace(blankParagraphDraft)

    expect(blankParagraphDraft.source).toBe('Alpha\n\nBeta\n')
    expect(blankParagraphDraft.source).not.toContain('\u00A0')
    expect(blankParagraphDraft.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(blankParagraphDraft.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(blankParagraphDraft, paragraphEnd + 1)
    )
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(
      'Alpha\n\u00A0\nBeta\n'
    )
  })

  test('uses a preview-only anchor when a provider miss happens in an empty document', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState(''), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])

    const anchored = applyDocumentProviderMissPlaceholderAnchor(rendered)
    const compileWorkspace = createEditorCompileWorkspace(anchored)

    expect(anchored.source).toBe('')
    expect(anchored.selectedSourceRange).toEqual(createSourceRangeForOffsets(anchored, 0))
    expect(anchored.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe('\u00A0')
  })

  test('uses a preview-only anchor for empty list marker caret mapping', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState(''), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])

    const selected = applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 0))
    const listDraft = applyDocumentTextInput(selected, '-')
    const compileWorkspace = createEditorCompileWorkspace(listDraft)

    expect(listDraft.source).toBe('- ')
    expect(listDraft.source).not.toContain('\u00A0')
    expect(listDraft.workspace.files[listDraft.workspace.mainFilePath]?.contents).toBe('')
    expect(listDraft.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe('- \u00A0')
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).not.toContain('▯')
    expect(compileWorkspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
  })

  test('uses a compile-valid preview-only anchor for an empty term-list marker caret', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState(''), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])

    const selected = applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 0))
    const termDraft = applyDocumentTextInput(selected, '/')
    const compileWorkspace = createEditorCompileWorkspace(termDraft)

    expect(termDraft.source).toBe('/ ')
    expect(termDraft.source).not.toContain('\u00A0')
    expect(termDraft.source).not.toContain(':')
    expect(termDraft.workspace.files[termDraft.workspace.mainFilePath]?.contents).toBe('')
    expect(termDraft.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe('/ \u00A0: ')
    expect(compileWorkspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
  })

  test('keeps empty structure anchor previews out of canonical source after render', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState(''), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])
    const selected = applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 0))
    const listDraft = applyDocumentTextInput(selected, '-')

    const previewed = applyRenderedSvgPages(listDraft, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])

    expect(previewed.source).toBe('- ')
    expect(previewed.source).not.toContain('\u00A0')
    expect(previewed.workspace.files[previewed.workspace.mainFilePath]?.contents).toBe('')
    expect(previewed.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(previewed.preview.snapshot.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(canResolveSelectedRenderedCaret(previewed)).toBe(true)
  })

  test('replaces an empty structure anchor preview with a normal text input draft', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState(''), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])
    const selected = applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 0))
    const listDraft = applyDocumentTextInput(selected, '-')
    const previewed = applyRenderedSvgPages(listDraft, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])

    const textDraft = applyDocumentTextInput(previewed, 'i')
    const compileWorkspace = createEditorCompileWorkspace(textDraft)

    expect(textDraft.source).toBe('- i')
    expect(textDraft.pendingSourcePatch?.kind).not.toBe('document-anchor-preview')
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe('- i')
  })

  test('turns anchor previews into ordinary document drafts when moving to real text', () => {
    const source = 'Alpha\n\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 2)),
      [{ pageIndex: 0, x: 90, y: 96, height: 16, kind: 'text' }]
    )
    const anchorState = applyDocumentTargetMoveIntent(
      selected,
      createDocumentTargetMoveIntent({
        candidateRange: createSourceRangeForOffsets(rendered, source.indexOf('\n\n') + 1),
        direction: 'down',
        target: null
      })
    )
    const betaRange = createSourceRangeForOffsets(anchorState ?? selected, source.indexOf('Beta'))

    const textState =
      anchorState &&
      applyDocumentTargetMoveIntent(
        anchorState,
        createDocumentTargetMoveIntent({
          candidateRange: betaRange,
          direction: 'down',
          target: { kind: 'text', range: betaRange }
        })
      )
    const compileWorkspace = createEditorCompileWorkspace(textState || selected)

    expect(anchorState?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(textState?.pendingSourcePatch?.kind).not.toBe('document-anchor-preview')
    expect(textState?.source).toBe(source)
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(source)
  })

  test('does not leave anchor previews in the compile workspace after clicking elsewhere', () => {
    const source = 'Alpha\n\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const selected = applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 2))
    const anchorState = applyDocumentTargetMoveIntent(
      selected,
      createDocumentTargetMoveIntent({
        candidateRange: createSourceRangeForOffsets(rendered, source.indexOf('\n\n') + 1),
        direction: 'down',
        target: null
      })
    )
    const betaRange = createSourceRangeForOffsets(anchorState ?? selected, source.indexOf('Beta'))

    const clickedState = anchorState
      ? applySelectedSourceRange(anchorState, betaRange)
      : selected
    const compileWorkspace = createEditorCompileWorkspace(clickedState)

    expect(anchorState?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(clickedState.pendingSourcePatch?.kind).not.toBe('document-anchor-preview')
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(source)
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).not.toContain(
      '\u00A0'
    )
  })


})
