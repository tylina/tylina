import { describe, expect, test, vi } from 'vitest'

import {
  TYLINA_RENDERED_EVENT,
  applyDocumentBackspace,
  applyDocumentCompositionCancel,
  applyDocumentCompositionCommit,
  applyDocumentCompositionPreview,
  applyDocumentCut,
  applyDocumentDelete,
  applyDocumentDragSelection,
  applyDocumentDoubleClickSelection,
  applyDocumentDeletionTargetResolution,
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

describe('desktop editor document deletion state', () => {
  test('backspace deletes the previous English source character from document mode', () => {
    const source = 'Hello world.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello world.</text></svg>'
      }
    ])
    const offset = source.indexOf(' world.')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )

    const nextState = applyDocumentBackspace(selected)

    expect(nextState.source).toBe('Hell world.\n')
    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(nextState, offset - 1)
    )
  })

  test('backspace deletes one previous Chinese source character instead of byte slices', () => {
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

    const nextState = applyDocumentBackspace(selected)

    expect(nextState.source).toBe('中光标。\n')
    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(nextState, offset - '文'.length)
    )
  })

  test('word backspace deletes the previous source word', () => {
    const source = 'Alpha beta 中文 foo-bar.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha beta 中文 foo-bar.</text></svg>'
      }
    ])
    const offset = source.indexOf('.')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )

    const nextState = applyDocumentBackspace(selected, 'word')

    expect(nextState.source).toBe('Alpha beta 中文 .\n')
    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(nextState, source.indexOf('foo-bar'))
    )
  })

  test('provider text or miss deletion keeps word backspace granularity', () => {
    const source = 'Alpha beta gamma.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha beta gamma.</text></svg>'
      }
    ])
    const offset = source.indexOf('.')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )

    const nextState = applyDocumentDeletionTargetResolution(
      selected,
      'backspace',
      null,
      'word'
    )

    expect(nextState.source).toBe('Alpha beta .\n')
    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(nextState, source.indexOf('gamma'))
    )
  })

  test('delete removes the next English source character from document mode', () => {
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

    const nextState = applyDocumentDelete(selected)

    expect(nextState.source).toBe('Hello orld.\n')
    expect(nextState.selectedSourceRange).toEqual(createSourceRangeForOffsets(nextState, offset))
  })

  test('delete removes one next Chinese source character instead of byte slices', () => {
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

    const nextState = applyDocumentDelete(selected)

    expect(nextState.source).toBe('中文标。\n')
    expect(nextState.selectedSourceRange).toEqual(createSourceRangeForOffsets(nextState, offset))
  })

  test('merges consecutive ordinary document text input into one undo transaction', () => {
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

    const first = applyDocumentTextInput(selected, 'a')
    const second = applyDocumentTextInput(first, 'b')
    const third = commitRenderedDraft(applyDocumentTextInput(second, 'c'))

    expect(third.source).toBe('Hello abcworld.\n')
    expect(third.history.undoStack).toHaveLength(1)
    expect(third.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      historyGroup: 'document-text-input',
      patch: {
        before: source,
        after: 'Hello abcworld.\n'
      },
      viewState: {
        mode: 'document',
        selectedSourceRange: createSourceRangeForOffsets(third, offset + 'abc'.length)
      }
    })

    const undone = applyEditorHistoryUndo(third)
    const redone = applyEditorHistoryRedo(undone)

    expect(undone.source).toBe(source)
    expect(undone.selectedSourceRange).toEqual(createSourceRangeForOffsets(undone, offset))
    expect(redone.source).toBe('Hello abcworld.\n')
    expect(redone.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(redone, offset + 'abc'.length)
    )
  })

  test('merges consecutive Chinese document text input with JavaScript source offsets', () => {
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

    const first = applyDocumentTextInput(selected, '输')
    const second = commitRenderedDraft(applyDocumentTextInput(first, '入'))

    expect(second.source).toBe('中文输入光标。\n')
    expect(second.history.undoStack).toHaveLength(1)
    expect(second.history.undoStack[0]).toMatchObject({
      historyGroup: 'document-text-input',
      patch: {
        before: source,
        after: '中文输入光标。\n'
      }
    })
    expect(second.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(second, offset + '输入'.length)
    )
  })


})
