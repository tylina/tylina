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
  createSourceRangeForOffsets,
  createSourceRangeForFileOffsets,
  withWorkspaceFile
} from './state-helpers'

describe('desktop editor source lens state', () => {
  test('reads selected source text from an imported workspace file for source lens editing', () => {
    const mainSource = '#import "dep.typ": dep_text\n#dep_text\n'
    const depFilePath = '/untitled/dep.typ'
    const depSource = '#let dep_text = [Imported 中文 English]\n'
    const rendered = applyRenderedSvgPages(
      withWorkspaceFile(createInitialEditorState(mainSource), depFilePath, depSource),
      [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Imported 中文 English</text></svg>'
        }
      ]
    )
    const start = depSource.indexOf('中文')
    const end = depSource.indexOf(']')
    const range = createSourceRangeForFileOffsets(depSource, depFilePath, start, end)

    expect(
      createSelectedSourceText({
        source: rendered.source,
        mainFilePath: rendered.workspace.mainFilePath,
        selectedSourceRange: range
      })
    ).toBeNull()
    expect(
      createSelectedWorkspaceSourceText({
        workspace: rendered.workspace,
        selectedSourceRange: range
      })
    ).toBe('中文 English')
  })

  test('changes the compile request key for imported source lens drafts without changing the main source', () => {
    const mainSource = '#import "dep.typ": dep_text\n#dep_text\n'
    const depFilePath = '/untitled/dep.typ'
    const depSource = '#let dep_text = [Imported 中文 English]\n'
    const rendered = applyRenderedSvgPages(
      withWorkspaceFile(createInitialEditorState(mainSource), depFilePath, depSource),
      [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Imported 中文 English</text></svg>'
        }
      ]
    )
    const start = depSource.indexOf('English')
    const end = start + 'English'.length
    const range = createSourceRangeForFileOffsets(depSource, depFilePath, start, end)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 104, y: 120, width: 56, height: 16 }
    ])

    const firstDraft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: 'English one 中文'
    })
    const secondDraft = applySourceLensPreviewDraft(firstDraft, {
      range,
      replacement: 'English two 中文'
    })

    expect(firstDraft.source).toBe(mainSource)
    expect(secondDraft.source).toBe(mainSource)
    expect(createEditorCompileRequestKey(firstDraft)).not.toBe(
      createEditorCompileRequestKey(secondDraft)
    )
    expect(createEditorCompileWorkspace(secondDraft).files[depFilePath]?.contents).toBe(
      '#let dep_text = [Imported 中文 English two 中文]\n'
    )
  })

  test('source lens commit promotes a successful mixed draft into one source patch history entry', () => {
    const source = '中文段落 English mixed words.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文段落 English mixed words.</text></svg>'
      }
    ])
    const start = source.indexOf('English')
    const end = start + 'English'.length
    const range = createSourceRangeForOffsets(rendered, start, end)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 104, y: 120, width: 56, height: 16 }
    ])
    const previewed = applyRenderedSvgPages(
      applySourceLensPreviewDraft(selected, {
        range,
        replacement: 'English edited 中文'
      }),
      [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文段落 English edited 中文 mixed words.</text></svg>'
        }
      ]
    )

    const committed = commitSourceLensPreviewDraft(previewed)
    const nextSource = '中文段落 English edited 中文 mixed words.\n'
    const caretOffset = start + 'English edited 中文'.length

    expect(committed.source).toBe(nextSource)
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(nextSource)
    expect(committed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(committed.preview.snapshot.sourceRevision).toBe(committed.workspace.sourceRevision)
    expect(committed.pendingSourcePatch).toBeNull()
    expect(committed.selectedRenderedSelectionBoxes).toEqual([])
    expect(committed.selectedSourceRange).toEqual(createSourceRangeForOffsets(committed, caretOffset))
    expect(committed.history.undoStack).toHaveLength(1)
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        before: source,
        after: nextSource
      },
      viewState: {
        mode: 'document',
        selectedSourceRange: createSourceRangeForOffsets(committed, caretOffset)
      }
    })

    expect(applyEditorHistoryUndo(committed).source).toBe(source)
  })


})
