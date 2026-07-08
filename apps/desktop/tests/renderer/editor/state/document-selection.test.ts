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

describe('desktop editor document selection state', () => {
  test('shrinks selection ladder back through provider-backed expansion history', () => {
    const source = '中文段落 English mixed words.\n'
    const state = createInitialEditorState(source)
    const wordRange = createSourceRangeForOffsets(
      state,
      source.indexOf('English'),
      source.indexOf('English') + 'English'.length
    )
    const paragraphRange = createSourceRangeForOffsets(
      state,
      source.indexOf('中文段落'),
      source.indexOf('words.') + 'words.'.length
    )
    const selected = applySelectedSourceRange(state, wordRange)
    const expanded = applySelectionLadderExpansion(selected, paragraphRange)
    const shrunk = applySelectionLadderShrink(expanded)

    expect(expanded.selectedSourceRange).toEqual(paragraphRange)
    expect(expanded.selectionLadderStack).toEqual([wordRange])
    expect(shrunk.selectedSourceRange).toEqual(wordRange)
    expect(shrunk.selectionLadderStack).toEqual([])
  })

  test('clears selection ladder history when selection changes outside ladder navigation', () => {
    const source = 'Alpha English beta.\n'
    const state = createInitialEditorState(source)
    const wordRange = createSourceRangeForOffsets(
      state,
      source.indexOf('English'),
      source.indexOf('English') + 'English'.length
    )
    const paragraphRange = createSourceRangeForOffsets(state, 0, source.indexOf('\n'))
    const otherCaret = createSourceRangeForOffsets(state, source.indexOf('beta'))
    const expanded = applySelectionLadderExpansion(
      applySelectedSourceRange(state, wordRange),
      paragraphRange
    )

    const moved = applySelectedSourceRange(expanded, otherCaret)

    expect(moved.selectedSourceRange).toEqual(otherCaret)
    expect(moved.selectionLadderStack).toEqual([])
  })

  test('creates a source-backed document drag selection from provider anchor and focus ranges', () => {
    const source = 'Hello 中文 English.\n'
    const state = createInitialEditorState(source)
    const anchorRange = createSourceRangeForOffsets(state, source.indexOf('中文'))
    const focusRange = createSourceRangeForOffsets(state, source.indexOf(' English'))
    const reversedRange = createSourceRangeBetweenSourceRanges({
      source,
      anchorRange: focusRange,
      focusRange: anchorRange
    })

    expect(
      createSourceRangeBetweenSourceRanges({
        source,
        anchorRange,
        focusRange
      })
    ).toEqual(createSourceRangeForOffsets(state, anchorRange.start.offset, focusRange.end.offset))
    expect(reversedRange).toEqual(
      createSourceRangeForOffsets(state, anchorRange.start.offset, focusRange.end.offset)
    )
  })

  test('records document drag selection anchor and focus for main-file ranges', () => {
    const source = 'Hello 中文 English.\n'
    const state = createInitialEditorState(source)
    const anchorRange = createSourceRangeForOffsets(state, source.indexOf('中文'))
    const focusRange = createSourceRangeForOffsets(state, source.indexOf(' English'))
    const selectedSourceRange = createSourceRangeBetweenSourceRanges({
      source,
      anchorRange,
      focusRange
    })

    if (!selectedSourceRange) {
      throw new Error('expected a same-file drag selection range')
    }

    const selectedState = applyDocumentDragSelection(state, {
      selectedSourceRange,
      anchorRange,
      focusRange
    })
    const reversedState = applyDocumentDragSelection(state, {
      selectedSourceRange,
      anchorRange: focusRange,
      focusRange: anchorRange
    })

    expect(selectedState.selectedSourceRange).toEqual(selectedSourceRange)
    expect(selectedState.documentSelectionAnchorOffset).toBe(anchorRange.start.offset)
    expect(selectedState.documentSelectionFocusOffset).toBe(focusRange.end.offset)
    expect(reversedState.documentSelectionAnchorOffset).toBe(focusRange.start.offset)
    expect(reversedState.documentSelectionFocusOffset).toBe(anchorRange.end.offset)
  })

  test('allows active drag selection results to paint before pointerup even when newer pointer moves are pending', () => {
    expect(
      canApplyResolvedDocumentDragSelection({
        currentRequestId: 4,
        lastAppliedRequestId: 0,
        requestId: 2,
        requireActiveDrag: true,
        hasActiveDrag: true
      })
    ).toBe(true)
    expect(
      canApplyResolvedDocumentDragSelection({
        currentRequestId: 4,
        lastAppliedRequestId: 3,
        requestId: 2,
        requireActiveDrag: true,
        hasActiveDrag: true
      })
    ).toBe(false)
    expect(
      canApplyResolvedDocumentDragSelection({
        currentRequestId: 5,
        lastAppliedRequestId: 3,
        requestId: 4,
        requireActiveDrag: false,
        hasActiveDrag: false
      })
    ).toBe(false)
    expect(
      canApplyResolvedDocumentDragSelection({
        currentRequestId: 5,
        lastAppliedRequestId: 3,
        requestId: 5,
        requireActiveDrag: false,
        hasActiveDrag: false
      })
    ).toBe(true)
  })

  test('extends document selection from the existing anchor on Shift+Click', () => {
    const source = 'Hello 中文 English.\n'
    const state = createInitialEditorState(source)
    const initialCaret = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, source.indexOf('中文'))
    )
    const forwardFocusRange = createSourceRangeForOffsets(
      state,
      source.indexOf(' English'),
      source.indexOf(' English') + 1
    )
    const reverseFocusRange = createSourceRangeForOffsets(
      state,
      source.indexOf('Hello'),
      source.indexOf('Hello') + 1
    )
    const selectedState = applyDocumentShiftClickSelection(
      initialCaret,
      forwardFocusRange
    )
    const reversedState = applyDocumentShiftClickSelection(selectedState, reverseFocusRange)

    expect(selectedState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(state, source.indexOf('中文'), source.indexOf(' English') + 1)
    )
    expect(selectedState.documentSelectionAnchorOffset).toBe(source.indexOf('中文'))
    expect(selectedState.documentSelectionFocusOffset).toBe(source.indexOf(' English') + 1)
    expect(reversedState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(state, source.indexOf('Hello'), source.indexOf('中文'))
    )
    expect(reversedState.documentSelectionAnchorOffset).toBe(source.indexOf('中文'))
    expect(reversedState.documentSelectionFocusOffset).toBe(source.indexOf('Hello') + 1)
  })

  test('selects an identifier-like word from a provider-backed document double click', () => {
    const source = 'alpha Typst-word 中文测试\n'
    const state = createInitialEditorState(source)
    const selectedState = applyDocumentDoubleClickSelection(
      state,
      createSourceRangeForOffsets(state, source.indexOf('Typst') + 2)
    )

    expect(selectedState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(
        state,
        source.indexOf('Typst-word'),
        source.indexOf('Typst-word') + 'Typst-word'.length
      )
    )
    expect(selectedState.documentSelectionAnchorOffset).toBe(source.indexOf('Typst-word'))
    expect(selectedState.documentSelectionFocusOffset).toBe(
      source.indexOf('Typst-word') + 'Typst-word'.length
    )
  })

  test('selects a contiguous CJK text run from a provider-backed document double click', () => {
    const source = 'alpha Typst-word 中文测试 mixed\n'
    const state = createInitialEditorState(source)
    const selectedState = applyDocumentDoubleClickSelection(
      state,
      createSourceRangeForOffsets(state, source.indexOf('测试') + 1)
    )

    expect(selectedState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(
        state,
        source.indexOf('中文测试'),
        source.indexOf('中文测试') + '中文测试'.length
      )
    )
    expect(selectedState.documentSelectionAnchorOffset).toBe(source.indexOf('中文测试'))
    expect(selectedState.documentSelectionFocusOffset).toBe(
      source.indexOf('中文测试') + '中文测试'.length
    )
  })

  test('reads selected English and Chinese source text from a non-collapsed main-file range', () => {
    const source = 'Hello 中文 English 世界.\n'
    const state = createInitialEditorState(source)
    const start = source.indexOf('中文')
    const end = source.indexOf(' 世界')
    const range = createSourceRangeForOffsets(state, start, end)

    expect(
      createSelectedSourceText({
        source,
        mainFilePath: state.workspace.mainFilePath,
        selectedSourceRange: range
      })
    ).toBe('中文 English')

    expect(
      createSelectedSourceText({
        source,
        mainFilePath: state.workspace.mainFilePath,
        selectedSourceRange: createSourceRangeForOffsets(state, start)
      })
    ).toBeNull()

    expect(
      createSelectedSourceText({
        source,
        mainFilePath: state.workspace.mainFilePath,
        selectedSourceRange: {
          ...range,
          filePath: '/untitled/other.typ',
          start: { ...range.start, path: '/untitled/other.typ' },
          end: { ...range.end, path: '/untitled/other.typ' }
        }
      })
    ).toBeNull()
  })

  test('replaces a selected English source range from document input', () => {
    const source = 'Hello draft world.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello draft world.</text></svg>'
      }
    ])
    const start = source.indexOf('draft')
    const end = start + 'draft'.length
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, start, end)
    )

    const nextState = applyDocumentTextInput(selected, 'published')

    expect(nextState.source).toBe('Hello published world.\n')
    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(nextState, start + 'published'.length)
    )
  })

  test('delete removes a selected source range and collapses the document caret', () => {
    const source = 'Delete selected text.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Delete selected text.</text></svg>'
      }
    ])
    const start = source.indexOf('selected ')
    const end = start + 'selected '.length
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, start, end)
    )

    const nextState = applyDocumentDelete(selected)

    expect(nextState.source).toBe('Delete text.\n')
    expect(nextState.selectedSourceRange).toEqual(createSourceRangeForOffsets(nextState, start))
  })

  test('cut removes selected English and Chinese source text through a pending document draft', () => {
    const source = 'Hello 中文 selected English world.\n第二行继续。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello 中文 selected English world. 第二行继续。</text></svg>'
      }
    ])
    const start = source.indexOf('中文')
    const end = source.indexOf('world')
    const selected = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, start, end)),
      [{ pageIndex: 0, x: 72, y: 120, width: 180, height: 16 }]
    )

    const draft = applyDocumentCut(selected)
    const nextSource = 'Hello world.\n第二行继续。\n'

    expect(draft.source).toBe(nextSource)
    expect(draft.pendingSourcePatch).toEqual({
      selectedSourceRange: createSourceRangeForOffsets(draft, start)
    })
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draft.selectedRenderedPositions).toEqual([])
    expect(draft.selectedRenderedSelectionBoxes).toEqual([])

    const committed = commitRenderedDraft(draft)
    expect(committed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(nextSource)
    expect(committed.history.undoStack).toHaveLength(1)
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        path: committed.workspace.mainFilePath,
        before: source,
        after: nextSource
      },
      viewState: {
        mode: 'document',
        selectedSourceRange: createSourceRangeForOffsets(committed, start)
      }
    })
  })

  test('opens a source lens on Enter for any document selection, but not text carets', () => {
    const source = 'Text before.\n#rect(width: 40pt, height: 20pt)\nText after.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Text before.</text><rect width="20" height="20" /><text>Text after.</text></svg>'
      }
    ])
    const textStart = source.indexOf('Text before')
    const textEnd = textStart + 'Text before'.length
    const rectStart = source.indexOf('rect')
    const rectEnd = source.indexOf(')\n') + 1
    const textCaret = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, textStart)),
      [{ pageIndex: 0, x: 72, y: 90, height: 16, kind: 'text' }]
    )
    const textDragSelection = applySelectedRenderedSelectionBoxes(
      applyDocumentDragSelection(rendered, {
        selectedSourceRange: createSourceRangeForOffsets(rendered, textStart, textEnd),
        anchorRange: createSourceRangeForOffsets(rendered, textStart),
        focusRange: createSourceRangeForOffsets(rendered, textEnd)
      }),
      [{ pageIndex: 0, x: 72, y: 90, width: 90, height: 16 }]
    )
    const structureSelection = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, rectStart, rectEnd)),
      [{ pageIndex: 0, x: 72, y: 120, width: 40, height: 20 }]
    )

    expect(shouldOpenDocumentSelectionLensOnEnter(textCaret)).toBe(false)
    expect(shouldOpenDocumentSelectionLensOnEnter(textDragSelection)).toBe(true)
    expect(shouldOpenDocumentSelectionLensOnEnter(structureSelection)).toBe(true)
  })

  test('paste replaces a selected source range and preserves newlines in source', () => {
    const source = 'Before middle after.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Before middle after.</text></svg>'
      }
    ])
    const start = source.indexOf('middle')
    const end = start + 'middle'.length
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, start, end)
    )

    const nextState = applyDocumentPaste(selected, '粘贴\ntext')
    const nextSource = 'Before 粘贴\ntext after.\n'
    const caretOffset = start + '粘贴\ntext'.length

    expect(nextState.source).toBe(nextSource)
    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(nextState, caretOffset)
    )
    expect(nextState.selectedSourceRange?.start).toMatchObject({
      line: 1,
      column: 'text'.length,
      offset: caretOffset
    })
  })


})
