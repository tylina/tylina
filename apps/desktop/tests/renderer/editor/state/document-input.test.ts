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

describe('desktop editor document input state', () => {
  test('inserts English document input through the current source caret', () => {
    const source = '= Draft\n\nHello world.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello world.</text></svg>'
      }
    ])
    const offset = source.indexOf(' world.')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 82, y: 96, height: 12, kind: 'text' }]
    )

    const nextState = applyDocumentTextInput(selected, ' typed')
    const nextSource = '= Draft\n\nHello typed world.\n'
    const caretOffset = offset + ' typed'.length

    expect(nextState.source).toBe(nextSource)
    expect(nextState.workspace.files[nextState.workspace.mainFilePath]?.contents).toBe(source)
    expect(nextState.workspace.sourceRevision).toBe(selected.workspace.sourceRevision)
    expect(nextState.workspace.renderGeneration).toBe(selected.workspace.renderGeneration)
    expect(nextState.preview).toBe(selected.preview)
    expect(nextState.compileStatus).toBe('success')
    expect(nextState.selectedRenderedPositions).toEqual([])
    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(nextState, caretOffset)
    )
  })

  test('keeps mixed Chinese and English document input as a draft until Typst compile succeeds', () => {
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

    expect(draft.source).toBe('Hello $world.\n中文继续。\n')
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draft.workspace.sourceRevision).toBe(selected.workspace.sourceRevision)
    expect(draft.history.undoStack).toHaveLength(0)
    expect(draft.history.redoStack).toHaveLength(0)
    expect(draft.preview).toBe(selected.preview)
    expect(draft.selectedSourceRange).toEqual(createSourceRangeForOffsets(draft, offset + 1))
  })

  test('creates a new source line for Enter input and keeps the caret on that line', () => {
    const source = 'AlphaBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>AlphaBeta</text></svg>'
      }
    ])
    const offset = source.indexOf('Beta')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )

    const nextState = applyDocumentTextInput(selected, '\n')

    expect(nextState.source).toBe('Alpha\nBeta\n')
    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(nextState, offset + 1)
    )
    expect(nextState.selectedSourceRange?.start).toMatchObject({
      line: 1,
      column: 0,
      offset: offset + 1
    })
  })

  test('keeps Shift+Enter replacement distinct from Command+Enter line-below insertion', () => {
    const source = 'Alpha Beta Gamma\nNext line\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha Beta Gamma</text><text>Next line</text></svg>'
      }
    ])
    const start = source.indexOf('Beta')
    const end = start + 'Beta'.length
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, start, end)
    )

    const shiftEnter = applyDocumentTextInput(selected, '\n')
    const commandEnter = applyDocumentInsertLineBelow(selected)

    expect(shiftEnter.source).toBe('Alpha \n Gamma\nNext line\n')
    expect(shiftEnter.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(shiftEnter, start + 1)
    )
    expect(commandEnter.source).toBe('Alpha Beta Gamma\n\nNext line\n')
    expect(commandEnter.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(commandEnter, source.indexOf('\n') + 1)
    )
    expect(commandEnter.selectedSourceRange?.start).toMatchObject({
      line: 1,
      column: 0,
      offset: source.indexOf('\n') + 1
    })
  })

  test('keeps ordinary input after Chinese IME commit instead of swallowing the first character', () => {
    const source = '中文光标。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文光标。</text></svg>'
      }
    ])
    const offset = source.indexOf('\n')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )
    const anchorState = applyDocumentTextInput(selected, ' ')
    const preedit = applyDocumentCompositionPreview(anchorState, 'ni')
    const finalDraft = applyDocumentCompositionCommit(preedit, '你')

    const digitDraft = applyDocumentTextInput(finalDraft, '1')
    const spaceDraft = applyDocumentTextInput(digitDraft, ' ')

    expect(finalDraft.source).toBe('中文光标。 你\n')
    expect(digitDraft.source).toBe('中文光标。 你1\n')
    expect(spaceDraft.source).toBe('中文光标。 你1 \n')
    expect(spaceDraft.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(
      createEditorCompileWorkspace(spaceDraft).files[spaceDraft.workspace.mainFilePath]
        ?.contents
    ).toBe('中文光标。 你1 \u00A0\n')
  })

  test('inserts Chinese document input with JavaScript source offsets and columns', () => {
    const source = 'English text.\n中文光标继续。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文光标继续。</text></svg>'
      }
    ])
    const offset = source.indexOf('光标')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )

    const nextState = applyDocumentTextInput(selected, '输入')
    const nextSource = 'English text.\n中文输入光标继续。\n'
    const caretOffset = offset + '输入'.length

    expect(nextState.source).toBe(nextSource)
    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(nextState, caretOffset)
    )
    expect(nextState.selectedSourceRange?.start).toMatchObject({
      line: 1,
      column: 4,
      offset: caretOffset
    })
    expect(
      createSourceSelectionForRange({
        source: nextState.source,
        mainFilePath: nextState.workspace.mainFilePath,
        selectedSourceRange: nextState.selectedSourceRange
      })
    ).toEqual({
      start: caretOffset,
      end: caretOffset
    })
  })

  test('paste inserts English and Chinese text through the current document source caret', () => {
    const source = 'Hello world.\n中文继续。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello world. 中文继续。</text></svg>'
      }
    ])
    const offset = source.indexOf('world')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )

    const nextState = applyDocumentPaste(selected, 'pasted 中文 ')
    const nextSource = 'Hello pasted 中文 world.\n中文继续。\n'
    const caretOffset = offset + 'pasted 中文 '.length

    expect(nextState.source).toBe(nextSource)
    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(nextState, caretOffset)
    )
    expect(nextState.selectedSourceRange?.start).toMatchObject({
      line: 0,
      column: caretOffset,
      offset: caretOffset
    })
  })

  test('does not merge Enter or paste into the ordinary document text input transaction', () => {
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
    const newline = commitRenderedDraft(applyDocumentTextInput(typed, '\n'))
    const pasted = commitRenderedDraft(applyDocumentPaste(newline, 'paste'))

    expect(pasted.source).toBe('Hello a\npasteworld.\n')
    expect(pasted.history.undoStack).toHaveLength(3)
    expect(pasted.history.undoStack[0]).toMatchObject({
      historyGroup: 'document-text-input',
      patch: { before: source, after: 'Hello aworld.\n' }
    })
    expect(pasted.history.undoStack[1]).not.toHaveProperty('historyGroup')
    expect(pasted.history.undoStack[2]).not.toHaveProperty('historyGroup')
  })

  test('source mode edits also enter the shared source patch history', () => {
    const state = setEditorMode(createInitialEditorState('Source text.\n'), 'source')

    const edited = updateEditorSource(state, 'Source edited text.\n')
    const undone = applyEditorHistoryUndo(edited)

    expect(edited.history.undoStack).toHaveLength(1)
    expect(edited.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        path: edited.workspace.mainFilePath,
        before: 'Source text.\n',
        after: 'Source edited text.\n'
      },
      viewState: { mode: 'source', selectedSourceRange: null }
    })
    expect(undone.source).toBe('Source text.\n')
    expect(undone.history.redoStack).toHaveLength(1)
  })

  test('allows Split document input only after the Document surface is active', () => {
    const source = 'Split text.\n'
    const baseState = createInitialEditorState(source)
    const caret = createSourceRangeForOffsets(baseState, source.indexOf('text'))
    const selected = applySelectedSourceRange(baseState, caret)
    const split = setEditorMode(setEditorMode(selected, 'source'), 'split')

    expect(split.activeEditingSurface).toBe('source')
    expect(applyDocumentTextInput(split, 'x')).toBe(split)

    const documentActive = activateDocumentEditingSurface(split)
    const documentDraft = applyDocumentTextInput(documentActive, 'x')

    expect(documentDraft.source).toBe('Split xtext.\n')
    expect(documentDraft.pendingSourcePatch).toEqual({
      selectedSourceRange: createSourceRangeForOffsets(documentDraft, source.indexOf('text') + 1),
      historyGroup: 'document-text-input'
    })

    const sourceActive = activateSourceEditingSurface(documentActive)

    expect(sourceActive.activeEditingSurface).toBe('source')
    expect(applyDocumentTextInput(sourceActive, 'y')).toBe(sourceActive)
  })


})
