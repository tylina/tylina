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
  createSourceRangeForOffsets,
  commitRenderedDraft
} from './helpers'

describe('desktop editor document IME state', () => {
  test('promotes a compiled mixed Chinese and English document draft into committed source history', () => {
    const source = 'Hello world.\n中文继续。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello world.</text><text>中文继续。</text></svg>'
      }
    ])
    const offset = source.indexOf('继续')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )
    const insertedText = '输入 typed '
    const committedSource = 'Hello world.\n中文输入 typed 继续。\n'
    const draft = applyDocumentTextInput(selected, insertedText)

    const committed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello world.</text><text>中文输入 typed 继续。</text></svg>'
      }
    ])

    expect(committed.source).toBe(committedSource)
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(
      committedSource
    )
    expect(committed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(committed.preview.snapshot.sourceRevision).toBe(committed.workspace.sourceRevision)
    expect(committed.history.undoStack).toHaveLength(1)
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        before: source,
        after: committedSource
      },
      viewState: {
        mode: 'document',
        selectedSourceRange: createSourceRangeForOffsets(committed, offset + insertedText.length)
      }
    })
    expect(committed.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(committed, offset + insertedText.length)
    )
  })

  test('keeps a failed mixed Chinese and English document draft out of committed source history', () => {
    const source = 'Hello world.\n中文继续。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello world.</text><text>中文继续。</text></svg>'
      }
    ])
    const offset = source.indexOf('world')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )
    const draft = applyDocumentTextInput(selected, '$')

    const failed = markEditorCompileFailed(draft, 'failed to compile Typst source')

    expect(failed.source).toBe('Hello $world.\n中文继续。\n')
    expect(failed.workspace.files[failed.workspace.mainFilePath]?.contents).toBe(source)
    expect(failed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(failed.preview).toBe(rendered.preview)
    expect(failed.compileStatus).toBe('failed')
    expect(failed.history.undoStack).toHaveLength(0)
  })

  test('extends a document text selection left through one Chinese character', () => {
    const source = 'Hello 中文 English.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello 中文 English.</text></svg>'
      }
    ])
    const chineseEndOffset = source.indexOf(' English')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, chineseEndOffset)
    )

    const nextState = applyDocumentSelectionMove(selected, 'left')

    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(
        nextState,
        chineseEndOffset - '文'.length,
        chineseEndOffset
      )
    )
  })

  test('commits Chinese IME composition text as one document source patch', () => {
    const source = '中文光标。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文光标。</text></svg>'
      }
    ])
    const offset = source.indexOf('光标')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )

    const committed = commitRenderedDraft(applyDocumentCompositionCommit(selected, '输入'))

    expect(committed.source).toBe('中文输入光标。\n')
    expect(committed.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(committed, offset + '输入'.length)
    )
    expect(committed.history.undoStack).toHaveLength(1)
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        before: source,
        after: '中文输入光标。\n'
      },
      viewState: {
        mode: 'document',
        selectedSourceRange: createSourceRangeForOffsets(committed, offset + '输入'.length)
      }
    })
    expect(committed.history.undoStack[0]).not.toHaveProperty('historyGroup')
  })

  test('replaces IME preedit with final composition text before committing source history', () => {
    const source = '中文光标。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文光标。</text></svg>'
      }
    ])
    const offset = source.indexOf('光标')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )
    const preedit = applyRenderedSvgPages(
      applyDocumentCompositionPreview(selected, 'ni'),
      [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文ni光标。</text></svg>'
        }
      ]
    )

    const finalDraft = applyDocumentCompositionCommit(preedit, '你')
    const committed = commitRenderedDraft(finalDraft)

    expect(finalDraft.source).toBe('中文你光标。\n')
    expect(finalDraft.pendingSourcePatch).toEqual({
      selectedSourceRange: createSourceRangeForOffsets(finalDraft, offset + '你'.length)
    })
    expect(finalDraft.preview).toBe(rendered.preview)
    expect(finalDraft.workspace.files[finalDraft.workspace.mainFilePath]?.contents).toBe(source)
    expect(committed.source).toBe('中文你光标。\n')
    expect(committed.history.undoStack).toHaveLength(1)
    expect(committed.history.undoStack[0]).toMatchObject({
      patch: {
        before: source,
        after: '中文你光标。\n'
      },
      viewState: {
        mode: 'document',
        selectedSourceRange: createSourceRangeForOffsets(committed, offset + '你'.length)
      }
    })
    expect(committed.history.undoStack[0]).not.toHaveProperty('historyGroup')
    expect(committed.history.undoStack[0]).not.toMatchObject({
      patch: { after: expect.stringContaining('ni') }
    })
  })

  test('keeps IME preedit compile failures out of the visible document error state', () => {
    const source = '中文光标。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文光标。</text></svg>'
      }
    ])
    const offset = source.indexOf('光标')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )
    const preedit = applyDocumentCompositionPreview(selected, 'ni')

    const failed = markEditorCompileFailed(preedit, 'unreachable')

    expect(preedit.pendingSourcePatch?.kind).toBe('document-composition-preview')
    expect(failed.source).toBe('中文ni光标。\n')
    expect(failed.pendingSourcePatch).toEqual(preedit.pendingSourcePatch)
    expect(failed.compileStatus).toBe(preedit.compileStatus)
    expect(failed.compileError).toBeNull()
    expect(failed.preview).toBe(rendered.preview)
  })

  test('cancels IME preedit without changing committed source or history', () => {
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
    const preedit = applyRenderedSvgPages(
      applyDocumentCompositionPreview(selected, 'ni'),
      [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文ni光标。</text></svg>'
        }
      ]
    )

    const cancelled = applyDocumentCompositionCancel(preedit)

    expect(cancelled.source).toBe(source)
    expect(cancelled.workspace.files[cancelled.workspace.mainFilePath]?.contents).toBe(source)
    expect(cancelled.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(cancelled.workspace.renderGeneration).toBe(rendered.workspace.renderGeneration)
    expect(cancelled.pendingSourcePatch).toBeNull()
    expect(cancelled.preview).toBe(rendered.preview)
    expect(cancelled.history.undoStack).toHaveLength(0)
    expect(cancelled.selectedSourceRange).toEqual(createSourceRangeForOffsets(cancelled, offset))
    expect(cancelled.selectedRenderedPositions).toEqual(selected.selectedRenderedPositions)
  })

  test('does not merge an IME composition commit into ordinary typing history', () => {
    const source = 'Hello world.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello world.</text></svg>'
      }
    ])
    const offset = source.indexOf('world')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )

    const typed = commitRenderedDraft(applyDocumentTextInput(selected, 'a'))
    const committed = commitRenderedDraft(applyDocumentCompositionCommit(typed, '输'))

    expect(committed.source).toBe('Hello a输world.\n')
    expect(committed.history.undoStack).toHaveLength(2)
    expect(committed.history.undoStack[0]).toMatchObject({
      historyGroup: 'document-text-input',
      patch: { before: source, after: 'Hello aworld.\n' }
    })
    expect(committed.history.undoStack[1]).toMatchObject({
      patch: { before: 'Hello aworld.\n', after: 'Hello a输world.\n' }
    })
    expect(committed.history.undoStack[1]).not.toHaveProperty('historyGroup')
  })


})
