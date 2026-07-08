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
  applyDocumentDeletionTargetResolution,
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
  createDocumentWhitespaceHint,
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
} from './editor-state'
import type { EditorState } from './editor-state'

describe('desktop editor state', () => {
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
  })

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

  test('starts runtime provider-backed sessions in first render pending without a fake document', () => {
    const state = createInitialLoadingEditorState()

    expect(state.compileStatus).toBe('first-render-pending')
    expect(state.preview.kind).toBe('loading')
    expect(state.preview.lines).toEqual([])
    expect(state.preview.svgPages).toEqual([])
    expect(createTestModeSnapshot(state)).toEqual({
      activeMode: 'document',
      activeEditingSurface: 'document',
      compileStatus: 'first-render-pending',
      compileError: null,
      previewKind: 'loading',
      renderGeneration: 0,
      sourceRevision: 0,
      selectedSourceRange: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: [],
      mainFilePath: '/untitled/main.typ',
      pageMetadata: []
    })
  })

  test('keeps first render compile requests in the first render pending state', () => {
    const state = createInitialLoadingEditorState()
    const compiling = markEditorCompiling(state)

    expect(compiling.compileStatus).toBe('first-render-pending')
    expect(compiling.compileError).toBeNull()
    expect(compiling.preview.kind).toBe('loading')
    expect(compiling.preview.lines).toEqual([])
    expect(compiling.preview.svgPages).toEqual([])
  })

  test('marks first render failures as an empty error state without scaffold fallback', () => {
    const state = createInitialLoadingEditorState()
    const failed = markEditorCompileFailed(state, 'missing package')

    expect(failed.compileStatus).toBe('first-render-failed')
    expect(failed.compileError).toBe('missing package')
    expect(failed.preview.kind).toBe('loading')
    expect(failed.preview.lines).toEqual([])
    expect(failed.preview.svgPages).toEqual([])
    expect(createTestModeSnapshot(failed)).toMatchObject({
      compileStatus: 'first-render-failed',
      compileError: 'missing package',
      previewKind: 'loading',
      pageMetadata: []
    })
  })

  test('source edits advance source revision and scaffold render generation', () => {
    const state = createInitialEditorState()
    const nextState = updateEditorSource(state, '= Changed\n\nMore text\n')

    expect(nextState.source).toBe('= Changed\n\nMore text\n')
    expect(nextState.workspace.sourceRevision).toBe(1)
    expect(nextState.workspace.renderGeneration).toBe(2)
    expect(nextState.preview.lines).toEqual(['= Changed', 'More text'])
    expect(createTestModeSnapshot(nextState)).toMatchObject({
      compileStatus: 'scaffold',
      compileError: null,
      previewKind: 'scaffold',
      renderGeneration: 2,
      sourceRevision: 1
    })
  })

  test('source edits keep the previous successful Typst preview until compile succeeds again', () => {
    const state = applyRenderedSvgPages(createInitialEditorState(), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Tylina</text></svg>'
      }
    ])

    const nextState = updateEditorSource(state, '= Broken $math\n')

    expect(nextState.source).toBe('= Broken $math\n')
    expect(nextState.workspace.sourceRevision).toBe(1)
    expect(nextState.workspace.renderGeneration).toBe(state.workspace.renderGeneration)
    expect(nextState.compileStatus).toBe('success')
    expect(nextState.preview).toBe(state.preview)
    expect(createTestModeSnapshot(nextState)).toMatchObject({
      compileError: null,
      previewKind: 'typst',
      renderGeneration: state.workspace.renderGeneration,
      sourceRevision: 1,
      pageMetadata: [
        {
          pageIndex: 0,
          pageSize: { width: 595, height: 842 },
          pageOffset: { x: 0, y: 0 }
        }
      ]
    })
    expect(nextState.preview.snapshot.sourceRevision).toBe(0)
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

  test('creates rendered hits from page-space points without visible text', () => {
    const state = applyRenderedSvgPages(createInitialEditorState(), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])

    const hit = createRenderedHitForPagePoint(state, {
      pageIndex: 0,
      pagePoint: { x: 120, y: 160 }
    })

    expect(hit).toEqual({
      pageIndex: 0,
      pagePoint: { x: 120, y: 160 },
      pageSize: { width: 595, height: 842 },
      pageOffset: { x: 0, y: 0 },
      renderGeneration: 2,
      sourceRevision: 0
    })
    expect(JSON.stringify(hit)).not.toContain('text')
    expect(JSON.stringify(hit)).not.toContain('svg')
  })

  test('maps client coordinates on a scaled SVG page back to Typst page coordinates', () => {
    expect(
      createPagePointFromClientPoint({
        clientPoint: { x: 248.75, y: 310.5 },
        pageRect: {
          left: 100,
          top: 200,
          width: 297.5,
          height: 421
        },
        pageSize: { width: 595, height: 842 }
      })
    ).toEqual({ x: 297.5, y: 221 })
  })

  test('records the provider source range as the selected range', () => {
    const state = createInitialEditorState()
    const range = {
      filePath: '/untitled/main.typ',
      start: { path: '/untitled/main.typ', line: 0, column: 0, offset: 0 },
      end: { path: '/untitled/main.typ', line: 0, column: 6, offset: 6 }
    }
    const nextState = applySelectedSourceRange(state, range)

    expect(nextState.selectedSourceRange).toEqual(range)
    expect(createTestModeSnapshot(nextState).selectedSourceRange).toEqual(range)
  })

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

  test('clears stale rendered positions when a new source range is selected', () => {
    const state = applySelectedRenderedSelectionBoxes(
      applySelectedRenderedPositions(createInitialEditorState(), [
        { pageIndex: 0, x: 129.5, y: 96.25, height: 13, kind: 'text' }
      ]),
      [{ pageIndex: 0, x: 129.5, y: 96.25, width: 48, height: 13 }]
    )
    const range = {
      filePath: '/untitled/main.typ',
      start: { path: '/untitled/main.typ', line: 2, column: 0, offset: 10 },
      end: { path: '/untitled/main.typ', line: 2, column: 0, offset: 10 }
    }

    const nextState = applySelectedSourceRange(state, range)

    expect(nextState.selectedSourceRange).toEqual(range)
    expect(nextState.selectedRenderedPositions).toEqual([])
    expect(nextState.selectedRenderedSelectionBoxes).toEqual([])
  })

  test('records provider rendered positions for the selected caret overlay', () => {
    const state = createInitialEditorState()
    const nextState = applySelectedRenderedPositions(state, [
      { pageIndex: 0, x: 129.5, y: 96.25, height: 13, kind: 'text' }
    ])

    expect(nextState.selectedRenderedPositions).toEqual([
      { pageIndex: 0, x: 129.5, y: 96.25, height: 13, kind: 'text' }
    ])
    expect(createTestModeSnapshot(nextState).selectedRenderedPositions).toEqual([
      { pageIndex: 0, x: 129.5, y: 96.25, height: 13, kind: 'text' }
    ])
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

  test('preserves an invisible source target when rendered selection boxes resolve empty', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const alphaOffset = source.indexOf('Alpha') + 'Alpha'.length
    const setStart = source.indexOf('#set')
    const setEnd = source.indexOf('\nBeta')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, alphaOffset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )
    const invisibleTarget =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, setStart),
          direction: 'down',
          target: {
            kind: 'invisibleSource',
            range: createSourceRangeForOffsets(rendered, setStart, setEnd)
          }
        })
      ) ?? selected

    const remapped = applySelectedRenderedSelectionBoxes(invisibleTarget, [])

    expect(remapped.documentInvisibleSourceTarget).toEqual(
      invisibleTarget.documentInvisibleSourceTarget
    )
    expect(remapped.selectedRenderedSelectionBoxes).toEqual([])
  })

  test('does not render source selection boxes for an invisible source target remap', () => {
    const source = 'Alpha\n#set text(red)\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const alphaOffset = source.indexOf('Alpha') + 'Alpha'.length
    const setStart = source.indexOf('#set')
    const setEnd = source.indexOf('\nBeta')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, alphaOffset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )
    const invisibleTarget =
      applyDocumentTargetMoveIntent(
        selected,
        createDocumentTargetMoveIntent({
          candidateRange: createSourceRangeForOffsets(rendered, setStart),
          direction: 'down',
          target: {
            kind: 'invisibleSource',
            range: createSourceRangeForOffsets(rendered, setStart, setEnd)
          }
        })
      ) ?? selected

    const remapped = applySelectedRenderedSelectionBoxes(invisibleTarget, [
      { pageIndex: 0, x: 72, y: 112, width: 96, height: 18 }
    ])

    expect(remapped.documentInvisibleSourceTarget).toEqual(
      invisibleTarget.documentInvisibleSourceTarget
    )
    expect(remapped.selectedRenderedSelectionBoxes).toEqual([])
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

  test('creates a same-line rendered selection box from provider-backed start and end positions', () => {
    const boxes = createRenderedSelectionBoxes({
      startPositions: [{ pageIndex: 0, x: 96, y: 120, height: 14, kind: 'text' }],
      endPositions: [{ pageIndex: 0, x: 156, y: 120, height: 14, kind: 'text' }]
    })

    expect(boxes).toEqual([{ pageIndex: 0, x: 96, y: 120, width: 60, height: 14 }])
    const overlayBox = createPageOverlaySelectionBox({
      box: boxes[0],
      pageSize: { width: 400, height: 200 }
    })
    expect(overlayBox.leftPercent).toBe(24)
    expect(overlayBox.topPercent).toBe(53)
    expect(overlayBox.widthPercent).toBe(15)
    expect(overlayBox.heightPercent).toBeCloseTo(7)
  })

  test('creates a source lens anchor from a mixed Chinese and English rendered selection box', () => {
    const source = '中文段落 English mixed words.\n'
    const rendered = createInitialEditorState(source)
    const start = source.indexOf('中文段落')
    const end = source.indexOf(' words.')
    const range = createSourceRangeForOffsets(rendered, start, end)
    const selected = applySelectedSourceRange(rendered, range)
    const anchor = createSourceLensOverlayAnchor({
      box: { pageIndex: 0, x: 20, y: 40, width: 60, height: 12 },
      pageSize: { width: 200, height: 100 }
    })

    expect(
      createSelectedSourceText({
        source,
        mainFilePath: selected.workspace.mainFilePath,
        selectedSourceRange: selected.selectedSourceRange
      })
    ).toBe('中文段落 English mixed')
    expect(anchor.leftPercent).toBe(40)
    expect(anchor.topPercent).toBeCloseTo(40)
    expect(anchor.horizontalPlacement).toBe('right')
    expect(anchor.verticalPlacement).toBe('below')
  })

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

  test('creates a source textarea selection from the current main-file range only', () => {
    const source = '= Tylina\n\nInline math $x + y$ continues.\n'
    const state = createInitialEditorState(source)
    const range = {
      filePath: state.workspace.mainFilePath,
      start: {
        path: state.workspace.mainFilePath,
        line: 2,
        column: 13,
        offset: source.indexOf('x + y')
      },
      end: {
        path: state.workspace.mainFilePath,
        line: 2,
        column: 18,
        offset: source.indexOf('x + y') + 'x + y'.length
      }
    }

    expect(
      createSourceSelectionForRange({
        source,
        mainFilePath: state.workspace.mainFilePath,
        selectedSourceRange: range
      })
    ).toEqual({
      start: source.indexOf('x + y'),
      end: source.indexOf('x + y') + 'x + y'.length
    })

    expect(
      createSourceSelectionForRange({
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

    expect(
      createSourceSelectionForRange({
        source,
        mainFilePath: state.workspace.mainFilePath,
        selectedSourceRange: {
          ...range,
          end: { ...range.end, offset: source.length + 1 }
        }
      })
    ).toBeNull()
  })

  test('creates a main-file source range from a textarea selection', () => {
    const source = 'Hello world.\n中文继续。\n'
    const state = createInitialEditorState(source)
    const start = source.indexOf('world')
    const end = source.indexOf('继续') + '继续'.length

    expect(
      createSourceRangeForSelection({
        source,
        mainFilePath: state.workspace.mainFilePath,
        selection: { start, end }
      })
    ).toEqual({
      filePath: state.workspace.mainFilePath,
      start: {
        path: state.workspace.mainFilePath,
        line: 0,
        column: 6,
        offset: start
      },
      end: {
        path: state.workspace.mainFilePath,
        line: 1,
        column: 4,
        offset: end
      }
    })

    expect(
      createSourceRangeForSelection({
        source,
        mainFilePath: state.workspace.mainFilePath,
        selection: { start: -1, end }
      })
    ).toBeNull()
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

  test('does not resolve rendered positions for a pending document draft selection', () => {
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

    const draft = applyDocumentCompositionCommit(selected, '输入 typed ')
    const committedSource = draft.workspace.files[draft.workspace.mainFilePath]?.contents

    expect(draft.compileStatus).toBe('success')
    expect(draft.source).toBe('Hello world.\n中文输入 typed 继续。\n')
    expect(committedSource).toBe(source)
    expect(draft.selectedSourceRange?.start.offset).toBeGreaterThan(source.length)
    expect(canResolveSelectedRenderedCaret(draft)).toBe(false)
    expect(canResolveSelectedRenderedCaret(commitRenderedDraft(draft))).toBe(true)
  })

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

  test('source editing after a failed document draft replaces the draft instead of asserting against committed source', () => {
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
    const failedDraft = markEditorCompileFailed(
      applyDocumentTextInput(selected, '$'),
      'failed to compile Typst source'
    )

    const sourceEdited = updateEditorSource(setEditorMode(failedDraft, 'source'), source)

    expect(sourceEdited.source).toBe(source)
    expect(sourceEdited.workspace.files[sourceEdited.workspace.mainFilePath]?.contents).toBe(
      source
    )
    expect(sourceEdited.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(sourceEdited.history.undoStack).toHaveLength(0)
    expect(sourceEdited.compileStatus).toBe('failed')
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

  test('uses a preview-only anchor after typing trailing whitespace in document text', () => {
    const source = 'Alpha\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text></svg>'
      }
    ])
    const lineEnd = source.indexOf('\n')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, lineEnd)
    )

    const spaceDraft = applyDocumentTextInput(selected, ' ')
    const compileWorkspace = createEditorCompileWorkspace(spaceDraft)

    expect(spaceDraft.source).toBe('Alpha \n')
    expect(spaceDraft.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(spaceDraft, lineEnd + 1)
    )
    expect(spaceDraft.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(spaceDraft.source).not.toContain('\u00A0')
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(
      'Alpha \u00A0\n'
    )
  })

  test('uses a preview-only anchor after Backspace leaves the caret after trailing whitespace', () => {
    const source = 'AB C\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>AB C</text></svg>'
      }
    ])
    const caretOffset = source.indexOf('C') + 'C'.length
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, caretOffset)
    )

    const draft = applyDocumentBackspace(selected)
    const compileWorkspace = createEditorCompileWorkspace(draft)

    expect(draft.source).toBe('AB \n')
    expect(draft.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(draft, source.indexOf('C'))
    )
    expect(draft.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(draft.source).not.toContain('\u00A0')
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(
      'AB \u00A0\n'
    )
  })

  test('backspace deletes ordinary trailing spaces before invisible source instead of opening a lens', () => {
    const source = 'English Typst preview sample.  \n#let x = 1\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>English Typst preview sample.</text></svg>'
      }
    ])
    const caretOffset = source.indexOf('\n#let')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, caretOffset)
    )
    const invisibleStart = caretOffset - 1
    const invisibleEnd = source.indexOf(' 1')
    const staleProviderTarget = {
      kind: 'invisibleSource' as const,
      range: createSourceRangeForOffsets(rendered, invisibleStart, invisibleEnd)
    }

    const draft = applyDocumentDeletionTargetResolution(
      selected,
      'backspace',
      staleProviderTarget
    )
    const compileWorkspace = createEditorCompileWorkspace(draft)

    expect(draft.source).toBe('English Typst preview sample. \n#let x = 1\n')
    expect(draft.selectedSourceRange).toEqual(createSourceRangeForOffsets(draft, caretOffset - 1))
    expect(draft.documentInvisibleSourceTarget).toBeNull()
    expect(draft.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(draft.source).not.toContain('\u00A0')
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(
      'English Typst preview sample. \u00A0\n#let x = 1\n'
    )
  })

  test('describes repeated spaces before the document caret for a compact visual hint', () => {
    const state = createInitialEditorState('Alpha   \n')
    const selected = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, 'Alpha   '.length)
    )

    expect(createDocumentWhitespaceHint(selected)).toEqual({
      kind: 'spaces',
      count: 3,
      label: '3␣'
    })
  })

  test('does not describe a single trailing space as a visual hint', () => {
    const state = createInitialEditorState('Alpha \n')
    const selected = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, 'Alpha '.length)
    )

    expect(createDocumentWhitespaceHint(selected)).toBeNull()
  })

  test('describes consecutive blank lines before the document caret for a compact visual hint', () => {
    const source = 'Alpha\n\n\nBeta\n'
    const state = createInitialEditorState(source)
    const selected = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, source.indexOf('Beta'))
    )

    expect(createDocumentWhitespaceHint(selected)).toEqual({
      kind: 'blank-lines',
      count: 2,
      label: '2↵'
    })
  })

  test('omits the leading one for a single blank line visual hint', () => {
    const source = 'Alpha\n\nBeta\n'
    const state = createInitialEditorState(source)
    const selected = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, source.indexOf('Beta'))
    )

    expect(createDocumentWhitespaceHint(selected)).toEqual({
      kind: 'blank-lines',
      count: 1,
      label: '↵'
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

  test('turns line-start heading, list, and enum markers into editable structures with a text-slot caret', () => {
    const source = 'Alpha\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const betaLineStart = source.indexOf('Beta')

    const heading = applyDocumentTextInput(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, betaLineStart)),
      '='
    )
    const list = applyDocumentTextInput(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, betaLineStart)),
      '-'
    )
    const enumeration = applyDocumentTextInput(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, betaLineStart)),
      '+'
    )

    expect(heading.source).toBe('Alpha\n= Beta\n')
    expect(heading.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(heading, betaLineStart + '= '.length)
    )
    expect(list.source).toBe('Alpha\n- Beta\n')
    expect(list.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(list, betaLineStart + '- '.length)
    )
    expect(enumeration.source).toBe('Alpha\n+ Beta\n')
    expect(enumeration.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(enumeration, betaLineStart + '+ '.length)
    )
    expect(heading.history.undoStack).toHaveLength(0)
    expect(heading.pendingSourcePatch?.selectedSourceRange).toEqual(
      heading.selectedSourceRange
    )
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

  test('uses invisible spacing anchors for empty heading, list, and enum text slots', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState(''), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])
    const selected = applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 0))

    const heading = applyDocumentTextInput(selected, '=')
    const list = applyDocumentTextInput(selected, '-')
    const enumeration = applyDocumentTextInput(selected, '+')

    expect(
      createEditorCompileWorkspace(heading).files[heading.workspace.mainFilePath]?.contents
    ).toBe('= \u00A0')
    expect(createEditorCompileWorkspace(list).files[list.workspace.mainFilePath]?.contents).toBe(
      '- \u00A0'
    )
    expect(
      createEditorCompileWorkspace(enumeration).files[enumeration.workspace.mainFilePath]?.contents
    ).toBe('+ \u00A0')
    expect(heading.source).toBe('= ')
    expect(list.source).toBe('- ')
    expect(enumeration.source).toBe('+ ')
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

  test('treats placeholder anchor compile failure as a DocumentTarget resolver miss', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState('Alpha\n\nBeta\n'), [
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
    const emptyLineTarget = applyDocumentCaretMove(selected, 'down')

    const failed = markEditorCompileFailed(
      emptyLineTarget,
      'failed to compile Typst source: invalid placeholder'
    )

    expect(emptyLineTarget.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(failed.pendingSourcePatch).toBeNull()
    expect(failed.source).toBe(rendered.source)
    expect(failed.workspace).toBe(rendered.workspace)
    expect(failed.preview).toBe(rendered.preview)
    expect(failed.compileStatus).toBe('failed')
    expect(failed.compileError).toContain('DocumentTarget placeholder anchor failed')
    expect(failed.compileError).toContain('invalid placeholder')
  })

  test('rolls back an uncommitted marker draft when its placeholder anchor cannot compile', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState(''), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])
    const selected = applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 0))
    const listDraft = applyDocumentTextInput(selected, '-')

    const failed = markEditorCompileFailed(listDraft, 'anchor source failed')

    expect(listDraft.source).toBe('- ')
    expect(listDraft.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(failed.source).toBe('')
    expect(failed.workspace.files[failed.workspace.mainFilePath]?.contents).toBe('')
    expect(failed.selectedSourceRange).toEqual(createSourceRangeForOffsets(failed, 0))
    expect(failed.pendingSourcePatch).toBeNull()
    expect(failed.history.undoStack).toHaveLength(0)
    expect(failed.compileStatus).toBe('failed')
    expect(failed.compileError).toContain('DocumentTarget placeholder anchor failed')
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

  test('keeps anchor placeholders out of Chinese IME preedit and commit sources', () => {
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
    const committed = commitRenderedDraft(finalDraft)

    expect(anchorState.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(
      createEditorCompileWorkspace(anchorState).files[anchorState.workspace.mainFilePath]
        ?.contents
    ).toContain('\u00A0')
    expect(preedit.source).toBe('中文光标。 ni\n')
    expect(preedit.source).not.toContain('\u00A0')
    expect(
      createEditorCompileWorkspace(preedit).files[preedit.workspace.mainFilePath]?.contents
    ).toBe('中文光标。 ni\n')
    expect(finalDraft.source).toBe('中文光标。 你\n')
    expect(finalDraft.source).not.toContain('\u00A0')
    expect(committed.source).toBe('中文光标。 你\n')
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(
      '中文光标。 你\n'
    )
    expect(committed.history.undoStack[0]?.patch.after).not.toContain('\u00A0')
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

  test('backspace degrades empty structure markers back to an ordinary empty edit position', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState(''), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])
    const selected = applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 0))

    for (const marker of ['=', '-', '+', '/']) {
      const markerDraft = applyDocumentTextInput(selected, marker)
      const degraded = applyDocumentBackspace(markerDraft)
      const compileWorkspace = createEditorCompileWorkspace(degraded)

      expect(degraded.source).toBe('')
      expect(degraded.selectedSourceRange).toEqual(createSourceRangeForOffsets(degraded, 0))
      expect(degraded.pendingSourcePatch?.kind).toBe('document-anchor-preview')
      expect(degraded.source).not.toContain('\u00A0')
      expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe('\u00A0')
    }
  })

  test('upgrades an existing empty heading marker when typing another heading marker at its text slot', () => {
    const source = '= Title\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Title</text></svg>'
      }
    ])
    const titleOffset = source.indexOf('Title')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, titleOffset)
    )

    const nextState = applyDocumentTextInput(selected, '=')

    expect(nextState.source).toBe('== Title\n')
    expect(nextState.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(nextState, '== '.length)
    )
  })

  test('treats heading, list, and enum markers as ordinary text away from a line-start caret', () => {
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

    expect(applyDocumentTextInput(selected, '=').source).toBe('Alpha=Beta\n')
    expect(applyDocumentTextInput(selected, '-').source).toBe('Alpha-Beta\n')
    expect(applyDocumentTextInput(selected, '+').source).toBe('Alpha+Beta\n')
  })

  test('moves the document caret left and right through English and Chinese source offsets', () => {
    const source = 'Hello 中文 English.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello 中文 English.</text></svg>'
      }
    ])
    const englishOffset = source.indexOf('English')
    const chineseEndOffset = source.indexOf(' English')
    const selectedEnglish = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, englishOffset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )

    const movedRight = applyDocumentCaretMove(selectedEnglish, 'right')
    const movedLeftFromChineseEnd = applyDocumentCaretMove(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, chineseEndOffset)),
      'left'
    )

    expect(movedRight.source).toBe(source)
    expect(movedRight.history.undoStack).toHaveLength(0)
    expect(movedRight.selectedRenderedPositions).toEqual([])
    expect(movedRight.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(movedRight, englishOffset + 'E'.length)
    )
    expect(movedLeftFromChineseEnd.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(movedLeftFromChineseEnd, chineseEndOffset - '文'.length)
    )
  })

  test('moves the document caret up and down by source line while preserving the column', () => {
    const source = 'Alpha\n中文Beta\nGamma\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>中文Beta</text><text>Gamma</text></svg>'
      }
    ])
    const betaColumnTwo = source.indexOf('Beta') + 'Be'.length
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, betaColumnTwo)),
      [{ pageIndex: 0, x: 122, y: 120, height: 16, kind: 'text' }]
    )

    const movedUp = applyDocumentCaretMove(selected, 'up')
    const movedDown = applyDocumentCaretMove(selected, 'down')

    expect(movedUp.selectedSourceRange).toEqual(createSourceRangeForOffsets(movedUp, 4))
    expect(movedUp.selectedSourceRange?.start).toMatchObject({
      line: 0,
      column: 4
    })
    expect(movedDown.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(movedDown, source.indexOf('Gamma') + 4)
    )
    expect(movedDown.selectedSourceRange?.start).toMatchObject({
      line: 2,
      column: 4
    })
    expect(movedDown.selectedRenderedPositions).toEqual([])
  })

  test('uses a placeholder anchor when caret movement lands on an empty line target', () => {
    const source = 'Alpha\n\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const alphaOffset = source.indexOf('Alpha') + 'Al'.length
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, alphaOffset)),
      [{ pageIndex: 0, x: 90, y: 96, height: 16, kind: 'text' }]
    )

    const movedDown = applyDocumentCaretMove(selected, 'down')
    const compileWorkspace = createEditorCompileWorkspace(movedDown)

    expect(movedDown.selectedSourceRange).toEqual(createSourceRangeForOffsets(movedDown, 6))
    expect(movedDown.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(movedDown.source).not.toContain('\u00A0')
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(
      'Alpha\n\u00A0\nBeta\n'
    )
  })

  test('applies provider document target priority after caret movement chooses a candidate offset', () => {
    const source = 'Alpha\n#rect(width: 40pt, height: 20pt)\n\nBeta\n#pagebreak()\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><rect width="40" height="20"/><text>Beta</text></svg>'
      }
    ])
    const alphaOffset = source.indexOf('Alpha') + 'Al'.length
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, alphaOffset)),
      [{ pageIndex: 0, x: 90, y: 96, height: 16, kind: 'text' }]
    )
    const rectStart = source.indexOf('#rect')
    const rectEnd = source.indexOf('\n\nBeta')
    const emptyLineOffset = source.indexOf('\n\n') + 1
    const pagebreakStart = source.indexOf('#pagebreak')
    const pagebreakEnd = source.length - 1
    const rectCandidate = createSourceRangeForOffsets(rendered, rectStart)
    const rectTargetRange = createSourceRangeForOffsets(rendered, rectStart, rectEnd)
    const emptyCandidate = createSourceRangeForOffsets(rendered, emptyLineOffset)
    const pagebreakCandidate = createSourceRangeForOffsets(rendered, pagebreakStart)
    const pagebreakTargetRange = createSourceRangeForOffsets(
      rendered,
      pagebreakStart,
      pagebreakEnd
    )

    const visibleIntent = createDocumentTargetMoveIntent({
      candidateRange: rectCandidate,
      direction: 'down',
      target: { kind: 'visibleStructure', range: rectTargetRange }
    })
    const invisibleIntent = createDocumentTargetMoveIntent({
      candidateRange: pagebreakCandidate,
      direction: 'down',
      target: { kind: 'invisibleSource', range: pagebreakTargetRange }
    })
    const placeholderIntent = createDocumentTargetMoveIntent({
      candidateRange: emptyCandidate,
      direction: 'down',
      target: null
    })

    const visibleState = applyDocumentTargetMoveIntent(selected, visibleIntent)
    const placeholderState = applyDocumentTargetMoveIntent(selected, placeholderIntent)

    expect(createDocumentCaretMoveTargetRange(selected, 'down')).toEqual(
      createSourceRangeForOffsets(rendered, source.indexOf('#rect') + alphaOffset)
    )
    expect(visibleIntent.kind).toBe('visible-structure')
    expect(visibleState?.selectedSourceRange).toEqual(rectTargetRange)
    expect(visibleState?.documentStructureSelectionReturnTarget).toEqual({
      enteredByDirection: 'down',
      originKind: 'text-caret',
      originRange: selected.selectedSourceRange
    })
    expect(visibleState?.pendingSourcePatch).toBeNull()
    expect(invisibleIntent.kind).toBe('invisible-source')
    expect(applyDocumentTargetMoveIntent(selected, invisibleIntent)).toMatchObject({
      selectedSourceRange: pagebreakTargetRange,
      documentInvisibleSourceTarget: {
        enteredByDirection: 'down',
        range: pagebreakTargetRange,
        returnRange: pagebreakCandidate
      },
      pendingSourcePatch: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    })
    expect(placeholderIntent.kind).toBe('placeholder-anchor')
    expect(placeholderState?.selectedSourceRange).toEqual(emptyCandidate)
    expect(placeholderState?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
  })

  test('moves out of a provider-backed structure selection instead of reselecting the same target', () => {
    const source = 'Alpha\n#rect(width: 40pt, height: 20pt)\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><rect width="40" height="20"/><text>Beta</text></svg>'
      }
    ])
    const rectStart = source.indexOf('#rect')
    const rectEnd = source.indexOf('\nBeta')
    const rectStartRange = createSourceRangeForOffsets(rendered, rectStart)
    const rectTargetRange = createSourceRangeForOffsets(rendered, rectStart, rectEnd)
    const selectedStructure = applyDocumentStructureSelectionRange(rendered, rectTargetRange, {
      enteredByDirection: 'left',
      originKind: 'text-caret',
      originRange: createSourceRangeForOffsets(rendered, rectEnd)
    })
    const boundaryCandidate = createDocumentCaretMoveTargetRange(selectedStructure, 'left')
    const repeatedTargetIntent = createDocumentTargetMoveIntent({
      candidateRange: boundaryCandidate ?? rectStartRange,
      direction: 'left',
      target: { kind: 'visibleStructure', range: rectTargetRange }
    })

    const escapedState = applyDocumentTargetMoveIntent(selectedStructure, repeatedTargetIntent)
    const compileWorkspace = createEditorCompileWorkspace(escapedState ?? selectedStructure)

    expect(boundaryCandidate).toEqual(rectStartRange)
    expect(repeatedTargetIntent.kind).toBe('visible-structure')
    expect(escapedState?.selectedSourceRange).toEqual(rectStartRange)
    expect(escapedState?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(
      'Alpha\n\u00A0#rect(width: 40pt, height: 20pt)\nBeta\n'
    )
  })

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

  test('uses placeholder as the provider-null else branch for trailing whitespace targets', () => {
    const source = 'Alpha \nBeta\n'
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
    const whitespaceOffset = source.indexOf('\n')
    const whitespaceCandidate = createSourceRangeForOffsets(rendered, whitespaceOffset)
    const placeholderIntent = createDocumentTargetMoveIntent({
      candidateRange: whitespaceCandidate,
      direction: 'right',
      target: null
    })

    const placeholderState = applyDocumentTargetMoveIntent(selected, placeholderIntent)
    const compileWorkspace = createEditorCompileWorkspace(placeholderState ?? selected)

    expect(placeholderIntent.kind).toBe('placeholder-anchor')
    expect(placeholderState?.selectedSourceRange).toEqual(whitespaceCandidate)
    expect(placeholderState?.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(placeholderState?.source).toBe(source)
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(
      'Alpha \u00A0\nBeta\n'
    )
  })

  test('does not create a placeholder anchor for provider-backed text caret targets', () => {
    const source = 'Alpha\n\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const selected = applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 2))
    const emptyLineRange = createSourceRangeForOffsets(rendered, source.indexOf('\n\n') + 1)
    const textIntent = createDocumentTargetMoveIntent({
      candidateRange: emptyLineRange,
      direction: 'down',
      target: { kind: 'text', range: emptyLineRange }
    })

    const textState = applyDocumentTargetMoveIntent(selected, textIntent)

    expect(textIntent.kind).toBe('text-caret')
    expect(textState?.selectedSourceRange).toEqual(emptyLineRange)
    expect(textState?.pendingSourcePatch).toBeNull()
  })

  test('clears the placeholder anchor when caret movement leaves an empty line target', () => {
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
    const emptyLineTarget = applyDocumentCaretMove(selected, 'down')

    const betaTarget = applyDocumentCaretMove(emptyLineTarget, 'down')

    expect(emptyLineTarget.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(betaTarget.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(betaTarget, source.indexOf('Beta'))
    )
    expect(betaTarget.pendingSourcePatch).toBeNull()
    expect(createEditorCompileWorkspace(betaTarget)).toBe(betaTarget.workspace)
  })

  test('collapses a document selection to the requested edge when moving the caret', () => {
    const source = 'Hello 中文 English.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello 中文 English.</text></svg>'
      }
    ])
    const start = source.indexOf('中文')
    const end = source.indexOf(' English')
    const selected = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, start, end)),
      [{ pageIndex: 0, x: 80, y: 96, width: 48, height: 16 }]
    )

    expect(applyDocumentCaretMove(selected, 'left').selectedSourceRange).toEqual(
      createSourceRangeForOffsets(selected, start)
    )
    expect(applyDocumentCaretMove(selected, 'right').selectedSourceRange).toEqual(
      createSourceRangeForOffsets(selected, end)
    )
    expect(applyDocumentCaretMove(selected, 'right').selectedRenderedSelectionBoxes).toEqual([])
  })

  test('keeps document feedback when caret movement hits the top document boundary', () => {
    const source = 'Alpha\nBeta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha</text><text>Beta</text></svg>'
      }
    ])
    const firstLineCaret = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, source.indexOf('l'))),
      [{ pageIndex: 0, x: 80, y: 96, height: 16, kind: 'text' }]
    )

    const upAtFirstLine = applyDocumentCaretMove(firstLineCaret, 'up')

    expect(upAtFirstLine).toBe(firstLineCaret)
  })

  test('extends and shrinks a document text selection with Shift+Arrow by source offsets', () => {
    const source = 'Hello world.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello world.</text></svg>'
      }
    ])
    const offset = source.indexOf('world')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 100, y: 96, height: 16, kind: 'text' }]
    )

    const first = applyDocumentSelectionMove(selected, 'right')
    const second = applyDocumentSelectionMove(first, 'right')
    const shrunk = applyDocumentSelectionMove(second, 'left')

    expect(first.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(first, offset, offset + 'w'.length)
    )
    expect(first.selectedRenderedPositions).toEqual([])
    expect(first.selectedRenderedSelectionBoxes).toEqual([])
    expect(second.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(second, offset, offset + 'wo'.length)
    )
    expect(shrunk.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(shrunk, offset, offset + 'w'.length)
    )
  })

  test('moves the document caret by semantic word boundaries', () => {
    const source = 'Hello, 世界 test_name foo-bar。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello, 世界 test_name foo-bar。</text></svg>'
      }
    ])
    const helloEnd = source.indexOf(',')
    const cjkStart = source.indexOf('世界')
    const cjkEnd = cjkStart + '世界'.length
    const snakeStart = source.indexOf('test_name')
    const snakeEnd = snakeStart + 'test_name'.length
    const kebabStart = source.indexOf('foo-bar')
    const kebabEnd = kebabStart + 'foo-bar'.length
    const punctuationEnd = source.indexOf('\n')

    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 0)),
        'right',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, helloEnd))
    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, cjkStart)),
        'right',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, cjkEnd))
    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, snakeStart)),
        'right',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, snakeEnd))
    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, kebabStart)),
        'right',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, kebabEnd))
    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, punctuationEnd)),
        'left',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, kebabEnd))
    expect(
      applyDocumentCaretMove(
        applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, kebabEnd)),
        'left',
        'word'
      ).selectedSourceRange
    ).toEqual(createSourceRangeForOffsets(rendered, kebabStart))
  })

  test('extends document selections by the same semantic word boundaries', () => {
    const source = 'Hello, 世界 test_name foo-bar。\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello, 世界 test_name foo-bar。</text></svg>'
      }
    ])
    const snakeStart = source.indexOf('test_name')
    const snakeEnd = snakeStart + 'test_name'.length
    const selectedStart = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, snakeStart)
    )
    const selectedEnd = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, snakeEnd)
    )

    const extendedRight = applyDocumentSelectionMove(selectedStart, 'right', 'word')
    const extendedLeft = applyDocumentSelectionMove(selectedEnd, 'left', 'word')

    expect(extendedRight.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(extendedRight, snakeStart, snakeEnd)
    )
    expect(extendedRight.documentSelectionAnchorOffset).toBe(snakeStart)
    expect(extendedRight.documentSelectionFocusOffset).toBe(snakeEnd)
    expect(extendedRight.selectedRenderedPositions).toEqual([])
    expect(extendedRight.selectedRenderedSelectionBoxes).toEqual([])
    expect(extendedLeft.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(extendedLeft, snakeStart, snakeEnd)
    )
    expect(extendedLeft.documentSelectionAnchorOffset).toBe(snakeEnd)
    expect(extendedLeft.documentSelectionFocusOffset).toBe(snakeStart)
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

  test('extends and shrinks a document text selection with Shift+Up/Down by source line columns', () => {
    const source = 'First English line.\n中文 second line.\nThird line.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>First English line.</text><text>中文 second line.</text><text>Third line.</text></svg>'
      }
    ])
    const caretOffset = source.indexOf('second') + 'sec'.length
    const previousLineOffset = source.indexOf('English')
    const nextLineOffset = source.indexOf('line.', source.indexOf('Third'))
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, caretOffset)
    )

    const extendedUp = applyDocumentSelectionMove(selected, 'up')
    const shrunkDown = applyDocumentSelectionMove(extendedUp, 'down')
    const extendedDown = applyDocumentSelectionMove(selected, 'down')

    expect(extendedUp.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(extendedUp, previousLineOffset, caretOffset)
    )
    expect(extendedUp.documentSelectionAnchorOffset).toBe(caretOffset)
    expect(extendedUp.documentSelectionFocusOffset).toBe(previousLineOffset)
    expect(extendedUp.selectedRenderedPositions).toEqual([])
    expect(extendedUp.selectedRenderedSelectionBoxes).toEqual([])
    expect(shrunkDown.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(shrunkDown, caretOffset)
    )
    expect(shrunkDown.documentSelectionAnchorOffset).toBe(caretOffset)
    expect(shrunkDown.documentSelectionFocusOffset).toBe(caretOffset)
    expect(extendedDown.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(extendedDown, caretOffset, nextLineOffset)
    )
  })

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

  test('cut does not delete the next character at a collapsed document caret', () => {
    const source = 'Hello 中文 English.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello 中文 English.</text></svg>'
      }
    ])
    const offset = source.indexOf('中文')
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, offset)
    )

    expect(applyDocumentCut(selected)).toBe(selected)
  })

  test('source lens preview draft replaces mixed Chinese and English source without committing history', () => {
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

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: 'English edited 中文'
    })
    const nextSource = '中文段落 English edited 中文 mixed words.\n'
    const compileWorkspace = createEditorCompileWorkspace(draft)

    expect(draft.source).toBe(source)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(draft.history.undoStack).toHaveLength(0)
    expect(draft.pendingSourcePatch).toMatchObject({
      kind: 'source-lens-preview',
      originalSource: source,
      selectedSourceRange: createSourceRangeForOffsets(
        draft,
        start + 'English edited 中文'.length
      )
    })
    expect(draft.selectedSourceRange).toEqual(range)
    expect(draft.selectedRenderedSelectionBoxes).toEqual(selected.selectedRenderedSelectionBoxes)
    expect(compileWorkspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(nextSource)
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

  test('does not render whitespace-only source selections as document selections', () => {
    const source = 'Before #rect(width: 40pt, height: 20pt)  After.\n'
    const state = createInitialEditorState(source)
    const spaceStart = source.indexOf('  After.')
    const textStart = source.indexOf('Before')

    expect(
      shouldRenderDocumentSourceSelectionRange(
        createSourceRangeForOffsets(state, spaceStart, spaceStart + 1),
        source
      )
    ).toBe(false)
    expect(
      shouldRenderDocumentSourceSelectionRange(
        createSourceRangeForOffsets(state, textStart, textStart + 'Before'.length),
        source
      )
    ).toBe(true)
  })

  test('turns document-active whitespace selections with no boxes into placeholder anchors', () => {
    const source = 'Alpha  Beta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha Beta</text></svg>'
      }
    ])
    const spaceStart = source.indexOf('  Beta')
    const selectedWhitespace = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, spaceStart, spaceStart + 1)
    )

    const anchored = applySelectedRenderedSelectionBoxes(selectedWhitespace, [])

    expect(anchored.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(anchored, spaceStart + 1)
    )
    expect(anchored.pendingSourcePatch?.kind).toBe('document-anchor-preview')
    expect(anchored.source).toBe(source)
    expect(createEditorCompileWorkspace(anchored).files[
      anchored.workspace.mainFilePath
    ]?.contents).toBe('Alpha \u00A0 Beta\n')
    expect(anchored.selectedRenderedSelectionBoxes).toEqual([])
  })

  test('source lens preview draft can edit an imported workspace file without rewriting the main source', () => {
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

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: 'English edited 中文'
    })
    const nextDepSource = '#let dep_text = [Imported 中文 English edited 中文]\n'
    const compileWorkspace = createEditorCompileWorkspace(draft)

    expect(draft.source).toBe(mainSource)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(mainSource)
    expect(draft.workspace.files[depFilePath]?.contents).toBe(depSource)
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(draft.history.undoStack).toHaveLength(0)
    expect(draft.pendingSourcePatch).toMatchObject({
      kind: 'source-lens-preview',
      filePath: depFilePath,
      originalSource: depSource,
      draftSource: nextDepSource,
      selectedSourceRange: createSourceRangeForFileOffsets(
        nextDepSource,
        depFilePath,
        start + 'English edited 中文'.length
      )
    })
    expect(compileWorkspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(compileWorkspace.files[compileWorkspace.mainFilePath]?.contents).toBe(mainSource)
    expect(compileWorkspace.files[depFilePath]?.contents).toBe(nextDepSource)

    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Imported 中文 English edited 中文</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(committed.source).toBe(mainSource)
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(mainSource)
    expect(committed.workspace.files[depFilePath]?.contents).toBe(nextDepSource)
    expect(committed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        path: depFilePath,
        before: depSource,
        after: nextDepSource
      }
    })

    const undone = applyEditorHistoryUndo(committed)
    expect(undone.source).toBe(mainSource)
    expect(undone.workspace.files[undone.workspace.mainFilePath]?.contents).toBe(mainSource)
    expect(undone.workspace.files[depFilePath]?.contents).toBe(depSource)
    expect(undone.workspace.sourceRevision).toBe(committed.workspace.sourceRevision + 1)
  })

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

  test('source lens preview starts a fresh patch when the replacement range changes', () => {
    const source = 'Alpha Beta Gamma\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha Beta Gamma</text></svg>'
      }
    ])
    const alphaRange = createSourceRangeForOffsets(
      rendered,
      source.indexOf('Alpha'),
      source.indexOf('Alpha') + 'Alpha'.length
    )
    const gammaRange = createSourceRangeForOffsets(
      rendered,
      source.indexOf('Gamma'),
      source.indexOf('Gamma') + 'Gamma'.length
    )
    const alphaSelected = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(rendered, alphaRange),
      [{ pageIndex: 0, x: 72, y: 96, width: 38, height: 16 }]
    )
    const alphaDraft = applySourceLensPreviewDraft(alphaSelected, {
      range: alphaRange,
      replacement: 'First'
    })
    const gammaSelected = applySelectedRenderedSelectionBoxes(
      applySelectedSourceRange(alphaDraft, gammaRange),
      [{ pageIndex: 0, x: 156, y: 96, width: 48, height: 16 }]
    )

    const gammaDraft = applySourceLensPreviewDraft(gammaSelected, {
      range: gammaRange,
      replacement: 'Last'
    })

    expect(gammaDraft.pendingSourcePatch).toMatchObject({
      kind: 'source-lens-preview',
      sourceRange: gammaRange,
      originalSelectedRenderedSelectionBoxes: [
        { pageIndex: 0, x: 156, y: 96, width: 48, height: 16 }
      ]
    })
    expect(createEditorCompileWorkspace(gammaDraft).files[
      gammaDraft.workspace.mainFilePath
    ]?.contents).toBe('Alpha Beta Last\n')
  })

  test('source pane follows an imported file source range instead of showing the main file', () => {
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
    const selected = setEditorMode(
      applySelectedSourceRange(
        rendered,
        createSourceRangeForFileOffsets(depSource, depFilePath, start, end)
      ),
      'source'
    )

    expect(createSourcePaneState(selected)).toEqual({
      filePath: depFilePath,
      document: {
        filePath: depFilePath,
        uri: 'untitled:///dep.typ',
        languageId: 'typst',
        version: selected.workspace.sourceRevision + 1,
        text: depSource
      },
      source: depSource,
      sourceSelection: { start, end }
    })
    expect(selected.workspace.mainFilePath).toBe('/untitled/main.typ')
    expect(selected.source).toBe(mainSource)
  })

  test('document source range selection rejects package or external file locations', () => {
    const mainSource = '#import "@preview/theorion:0.6.0": *\n#theorem[Title][Body]\n'
    const packageFilePath =
      '/Users/orangex4/Library/Caches/typst/packages/preview/theorion/0.6.0/lib.typ'
    const packageSource = '#let theorem(title, body) = block(body)\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(mainSource), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Body</text></svg>'
      }
    ])
    const selectedMain = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, mainSource.indexOf('Body'))
    )

    const rejected = applySelectedSourceRange(
      selectedMain,
      createSourceRangeForFileOffsets(
        packageSource,
        packageFilePath,
        packageSource.indexOf('theorem')
      )
    )

    expect(rejected).toBe(selectedMain)
    expect(createSourcePaneState(rejected)).toMatchObject({
      filePath: '/untitled/main.typ',
      source: mainSource
    })
  })

  test('source pane edits an imported file without rewriting the main source', () => {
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
    const nextDepSource = '#let dep_text = [Imported 中文 English edited]\n'

    const edited = updateEditorSourceFile(
      setEditorMode(rendered, 'source'),
      depFilePath,
      nextDepSource
    )

    expect(edited.source).toBe(mainSource)
    expect(edited.workspace.files[edited.workspace.mainFilePath]?.contents).toBe(mainSource)
    expect(edited.workspace.files[depFilePath]?.contents).toBe(nextDepSource)
    expect(edited.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(edited.preview).toBe(rendered.preview)
    expect(edited.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        path: depFilePath,
        before: depSource,
        after: nextDepSource
      }
    })

    const undone = applyEditorHistoryUndo(edited)
    expect(undone.source).toBe(mainSource)
    expect(undone.workspace.files[undone.workspace.mainFilePath]?.contents).toBe(mainSource)
    expect(undone.workspace.files[depFilePath]?.contents).toBe(depSource)
  })

  test('source pane stays on the imported file after editing it', () => {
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
    const selected = applySelectedSourceRange(
      setEditorMode(rendered, 'source'),
      createSourceRangeForFileOffsets(depSource, depFilePath, start)
    )
    const nextDepSource = '#let dep_text = [Imported 中文 English edited]\n'

    const edited = updateEditorSourceFile(selected, depFilePath, nextDepSource)

    expect(createSourcePaneState(edited)).toMatchObject({
      filePath: depFilePath,
      source: nextDepSource
    })
  })

  test('opens a workspace Typst file in the source pane without switching the main file', () => {
    const mainSource = '#import "dep.typ": dep_text\n#dep_text\n'
    const depFilePath = '/untitled/dep.typ'
    const depSource = '#let dep_text = [Imported 中文 English]\n'
    const rendered = applySelectedRenderedPositions(
      applySelectedSourceRange(
        withWorkspaceFile(createInitialEditorState(mainSource), depFilePath, depSource),
        createSourceRangeForOffsets(createInitialEditorState(mainSource), mainSource.indexOf('dep_text'))
      ),
      [{ pageIndex: 0, x: 20, y: 30, height: 12, kind: 'text' }]
    )

    const opened = openEditorSourceFile(rendered, depFilePath)

    expect(opened.mode).toBe('split')
    expect(opened.activeEditingSurface).toBe('source')
    expect(opened.activeSourceFilePath).toBe(depFilePath)
    expect(opened.workspace.mainFilePath).toBe('/untitled/main.typ')
    expect(opened.source).toBe(mainSource)
    expect(opened.workspace.files[depFilePath]?.contents).toBe(depSource)
    expect(opened.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(opened.history).toBe(rendered.history)
    expect(opened.selectedSourceRange).toBeNull()
    expect(opened.selectedRenderedPositions).toEqual([])
    expect(opened.selectedRenderedSelectionBoxes).toEqual([])
    expect(createSourcePaneState(opened)).toMatchObject({
      filePath: depFilePath,
      source: depSource,
      sourceSelection: null
    })
  })

  test('does not open missing, non-Typst, or pending-draft source files', () => {
    const state = withWorkspaceFile(
      createInitialEditorState('= Main\n'),
      '/untitled/readme.md',
      '# Notes\n'
    )
    const selected = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, '= '.length)
    )
    const draft = applyDocumentTextInput(selected, 'Draft ')

    expect(openEditorSourceFile(state, '/untitled/missing.typ')).toBe(state)
    expect(openEditorSourceFile(state, '/untitled/readme.md')).toBe(state)
    expect(openEditorSourceFile(draft, '/untitled/main.typ')).toBe(draft)
  })

  test('switches the workspace main Typst file without inventing source history', () => {
    const mainSource = '= Main\n'
    const chapterPath = '/untitled/chapter.typ'
    const chapterSource = '= Chapter\n中文正文。\n'
    const rendered = applySelectedRenderedPositions(
      applySelectedSourceRange(
        withWorkspaceFile(createInitialEditorState(mainSource), chapterPath, chapterSource),
        createSourceRangeForOffsets(createInitialEditorState(mainSource), mainSource.indexOf('Main'))
      ),
      [{ pageIndex: 0, x: 20, y: 30, height: 12, kind: 'text' }]
    )

    const switched = switchEditorWorkspaceMainFile(rendered, chapterPath)

    expect(switched.workspace.mainFilePath).toBe(chapterPath)
    expect(switched.source).toBe(chapterSource)
    expect(switched.workspace.files[chapterPath]?.contents).toBe(chapterSource)
    expect(switched.activeSourceFilePath).toBe(chapterPath)
    expect(switched.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(switched.history).toBe(rendered.history)
    expect(switched.pendingSourcePatch).toBeNull()
    expect(switched.selectedSourceRange).toBeNull()
    expect(switched.selectedRenderedPositions).toEqual([])
    expect(switched.selectedRenderedSelectionBoxes).toEqual([])
    expect(createSourcePaneState(switched)).toMatchObject({
      filePath: chapterPath,
      source: chapterSource
    })
  })

  test('does not switch the workspace main file to missing or non-Typst entries', () => {
    const state = withWorkspaceFile(
      createInitialEditorState('= Main\n'),
      '/untitled/readme.md',
      '# Not Typst\n'
    )

    expect(switchEditorWorkspaceMainFile(state, '/untitled/missing.typ')).toBe(state)
    expect(switchEditorWorkspaceMainFile(state, '/untitled/readme.md')).toBe(state)
  })

  test('scrolls long bilingual source selections into the source pane viewport', () => {
    const source = Array.from(
      { length: 80 },
      (_, index) => `第 ${index + 1} 行中文 English source line.`
    ).join('\n')
    const selectionStart = source.indexOf('第 64 行中文')
    const selection = {
      start: selectionStart,
      end: selectionStart + '第 64 行中文 English'.length
    }

    const scrolledTop = createSourcePaneSelectionScrollTop({
      source,
      selection,
      currentScrollTop: 0,
      clientHeight: 240,
      lineHeight: 20,
      paddingTop: 64,
      paddingBottom: 64
    })
    const unchangedTop = createSourcePaneSelectionScrollTop({
      source,
      selection,
      currentScrollTop: scrolledTop,
      clientHeight: 240,
      lineHeight: 20,
      paddingTop: 64,
      paddingBottom: 64
    })
    const firstLineTop = createSourcePaneSelectionScrollTop({
      source,
      selection: { start: 0, end: '第 1 行中文 English'.length },
      currentScrollTop: 200,
      clientHeight: 240,
      lineHeight: 20,
      paddingTop: 64,
      paddingBottom: 64
    })

    expect(scrolledTop).toBeGreaterThan(900)
    expect(scrolledTop).toBeLessThan(1200)
    expect(unchangedTop).toBe(scrolledTop)
    expect(firstLineTop).toBe(0)
  })

  test('debounces compile scheduling only for source lens preview drafts', () => {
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
    const selected = applySelectedSourceRange(
      rendered,
      createSourceRangeForOffsets(rendered, start, end)
    )
    const documentDraft = applyDocumentTextInput(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, start)),
      'typed '
    )
    const sourceLensDraft = applySourceLensPreviewDraft(selected, {
      range: createSourceRangeForOffsets(rendered, start, end),
      replacement: 'English edited 中文'
    })

    expect(createEditorCompileDelayMs(rendered)).toBe(0)
    expect(createEditorCompileDelayMs(documentDraft)).toBe(0)
    expect(createEditorCompileDelayMs(sourceLensDraft)).toBe(SOURCE_LENS_PREVIEW_DEBOUNCE_MS)
    expect(SOURCE_LENS_PREVIEW_DEBOUNCE_MS).toBeGreaterThan(0)
  })

  test('source lens successful preview updates SVG without committing the undo transaction', () => {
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
    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: 'English edited 中文'
    })

    expect(draft.compileStatus).toBe('compiling')

    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文段落 English edited 中文 mixed words.</text></svg>'
      }
    ])

    expect(previewed.source).toBe(source)
    expect(previewed.preview.svgPages[0]?.svg).toContain('English edited 中文')
    expect(previewed.workspace.files[previewed.workspace.mainFilePath]?.contents).toBe(source)
    expect(previewed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(previewed.preview.snapshot.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(previewed.pendingSourcePatch).toMatchObject({ kind: 'source-lens-preview' })
    expect(previewed.history.undoStack).toHaveLength(0)
    expect(previewed.selectedRenderedSelectionBoxes).toEqual(selected.selectedRenderedSelectionBoxes)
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

  test('source lens preview and commit edit a package label with mixed Chinese and English text', () => {
    const source = `#import "@preview/cetz:0.4.2": canvas
#import "@preview/cetz-plot:0.1.3": plot
#set page(width: 280pt, height: 200pt, margin: 14pt)
#canvas({
  plot.plot(
    x-label: [中文 X English axis],
    legend: "north-west",
    {
      plot.add(
        ((0, 0), (1, 1)),
        label: [中文 Plot English curve],
      )
    },
  )
})
`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 280, height: 200 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Plot English curve</text></svg>'
      }
    ])
    const labelStart = source.indexOf('中文 Plot English curve')
    const labelEnd = labelStart + '中文 Plot English curve'.length
    const range = createSourceRangeForOffsets(rendered, labelStart, labelEnd)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 40, y: 48, width: 148, height: 18 }
    ])

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: '中文 Plot Edited English curve'
    })
    const draftCompileWorkspace = createEditorCompileWorkspace(draft)
    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 280, height: 200 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Plot Edited English curve</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(draft.source).toBe(source)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draftCompileWorkspace.files[draftCompileWorkspace.mainFilePath]?.contents).toContain(
      '中文 Plot Edited English curve'
    )
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(previewed.preview.snapshot.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(previewed.history.undoStack).toHaveLength(0)
    expect(committed.source).toContain('中文 Plot Edited English curve')
    expect(committed.source).not.toContain('中文 Plot English curve')
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(
      committed.source
    )
    expect(committed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        before: source,
        after: committed.source
      }
    })
  })

  test('source lens preview and commit edit a Lilaq package label with mixed Chinese and English text', () => {
    const source = `#import "@preview/lilaq:0.6.0" as lq
#set page(width: 300pt, height: 220pt, margin: 14pt)
#lq.diagram(
  width: 7cm,
  height: 4.2cm,
  title: [中文 Lilaq English Chart],
  xlabel: [English X 中文 axis],
  ylabel: [中文 Y English axis],
  legend: (position: top),
  xlim: (0, 3),
  ylim: (0, 9),
  lq.plot(
    (0, 1, 2, 3),
    (0, 1, 4, 9),
    mark: "o",
    color: blue,
    label: [中文 Lilaq English series],
  ),
)
`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 300, height: 220 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Lilaq English series</text></svg>'
      }
    ])
    const labelStart = source.indexOf('中文 Lilaq English series')
    const labelEnd = labelStart + '中文 Lilaq English series'.length
    const range = createSourceRangeForOffsets(rendered, labelStart, labelEnd)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 82, y: 56, width: 156, height: 18 }
    ])

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: '中文 Lilaq Edited English series'
    })
    const draftCompileWorkspace = createEditorCompileWorkspace(draft)
    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 300, height: 220 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Lilaq Edited English series</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(draft.source).toBe(source)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draftCompileWorkspace.files[draftCompileWorkspace.mainFilePath]?.contents).toContain(
      '中文 Lilaq Edited English series'
    )
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(previewed.preview.snapshot.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(previewed.history.undoStack).toHaveLength(0)
    expect(committed.source).toContain('中文 Lilaq Edited English series')
    expect(committed.source).not.toContain('中文 Lilaq English series')
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(
      committed.source
    )
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        before: source,
        after: committed.source
      }
    })
  })

  test('source lens preview and commit edit a Theorion theorem body with mixed Chinese and English text', () => {
    const source = `#import "@preview/theorion:0.4.0": *
#show: show-theorion
#set page(width: 280pt, height: 180pt, margin: 16pt)
#theorem(title: "中文 English theorem title")[
  中文 theorem body with English text.
]
After theorem.
`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 280, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 theorem body with English text.</text></svg>'
      }
    ])
    const bodyStart = source.indexOf('中文 theorem body')
    const bodyEnd = bodyStart + '中文 theorem body with English text.'.length
    const range = createSourceRangeForOffsets(rendered, bodyStart, bodyEnd)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 20, y: 68, width: 218, height: 18 }
    ])

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: '中文 theorem body with Edited English text.'
    })
    const draftCompileWorkspace = createEditorCompileWorkspace(draft)
    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 280, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 theorem body with Edited English text.</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(draft.source).toBe(source)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draftCompileWorkspace.files[draftCompileWorkspace.mainFilePath]?.contents).toContain(
      '中文 theorem body with Edited English text.'
    )
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(previewed.preview.snapshot.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(previewed.history.undoStack).toHaveLength(0)
    expect(committed.source).toContain('中文 theorem body with Edited English text.')
    expect(committed.source).not.toContain('中文 theorem body with English text.')
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(
      committed.source
    )
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        before: source,
        after: committed.source
      }
    })
  })

  test('source lens preview and commit edit a Touying slide body with mixed Chinese and English text', () => {
    const source = `#import "@preview/touying:0.7.3": *
#import themes.simple: *
#show: simple-theme.with(
  aspect-ratio: "16-9",
  config-page(width: 320pt, height: 180pt),
)
#set text(size: 12pt)
= 中文 Touying English Deck
== 中文 First English Slide
中文 Touying English first slide body.
== Second Slide
Second Touying English slide body.
`
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 320, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Touying English first slide body.</text></svg>'
      },
      {
        pageIndex: 1,
        pageSize: { width: 320, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Second Touying English slide body.</text></svg>'
      }
    ])
    const bodyStart = source.indexOf('中文 Touying English first slide body.')
    const bodyEnd = bodyStart + '中文 Touying English first slide body.'.length
    const range = createSourceRangeForOffsets(rendered, bodyStart, bodyEnd)
    const selected = applySelectedRenderedSelectionBoxes(applySelectedSourceRange(rendered, range), [
      { pageIndex: 0, x: 24, y: 84, width: 226, height: 18 }
    ])

    const draft = applySourceLensPreviewDraft(selected, {
      range,
      replacement: '中文 Touying Edited English first slide body.'
    })
    const draftCompileWorkspace = createEditorCompileWorkspace(draft)
    const previewed = applyRenderedSvgPages(draft, [
      {
        pageIndex: 0,
        pageSize: { width: 320, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>中文 Touying Edited English first slide body.</text></svg>'
      },
      {
        pageIndex: 1,
        pageSize: { width: 320, height: 180 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Second Touying English slide body.</text></svg>'
      }
    ])
    const committed = commitSourceLensPreviewDraft(previewed)

    expect(draft.source).toBe(source)
    expect(draft.workspace.files[draft.workspace.mainFilePath]?.contents).toBe(source)
    expect(draftCompileWorkspace.files[draftCompileWorkspace.mainFilePath]?.contents).toContain(
      '中文 Touying Edited English first slide body.'
    )
    expect(draft.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(previewed.preview.svgPages).toHaveLength(2)
    expect(previewed.preview.snapshot.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(previewed.history.undoStack).toHaveLength(0)
    expect(committed.source).toContain('中文 Touying Edited English first slide body.')
    expect(committed.source).not.toContain('中文 Touying English first slide body.')
    expect(committed.workspace.files[committed.workspace.mainFilePath]?.contents).toBe(
      committed.source
    )
    expect(committed.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision + 1)
    expect(committed.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        before: source,
        after: committed.source
      }
    })
  })

  test('source lens cancel restores original Chinese and English preview after a failed draft', () => {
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
    const failed = markEditorCompileFailed(
      applySourceLensPreviewDraft(selected, {
        range,
        replacement: '$ broken 中文'
      }),
      'failed to compile Typst source'
    )

    const cancelled = cancelSourceLensPreviewDraft(failed)

    expect(cancelled.source).toBe(source)
    expect(cancelled.workspace.files[cancelled.workspace.mainFilePath]?.contents).toBe(source)
    expect(cancelled.workspace.sourceRevision).toBe(rendered.workspace.sourceRevision)
    expect(cancelled.workspace.renderGeneration).toBe(rendered.workspace.renderGeneration)
    expect(cancelled.preview).toBe(rendered.preview)
    expect(cancelled.compileStatus).toBe('success')
    expect(cancelled.compileError).toBeNull()
    expect(cancelled.pendingSourcePatch).toBeNull()
    expect(cancelled.history.undoStack).toHaveLength(0)
    expect(cancelled.selectedSourceRange).toEqual(range)
    expect(cancelled.selectedRenderedSelectionBoxes).toEqual(selected.selectedRenderedSelectionBoxes)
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

  test('records document text input as a shared source patch history transaction', () => {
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

    const draft = applyDocumentTextInput(selected, 'typed ')
    const nextState = commitRenderedDraft(draft)

    expect(nextState.source).toBe('Hello typed world.\n')
    expect(nextState.history.undoStack).toHaveLength(1)
    expect(nextState.history.redoStack).toHaveLength(0)
    expect(nextState.history.undoStack[0]).toMatchObject({
      kind: 'source-patch',
      patch: {
        path: nextState.workspace.mainFilePath,
        before: source,
        after: 'Hello typed world.\n'
      },
      viewState: {
        mode: 'document',
        selectedSourceRange: createSourceRangeForOffsets(nextState, offset + 'typed '.length)
      }
    })
  })

  test('undo restores a document source patch through a new source revision', () => {
    const source = 'Hello world.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Hello world.</text></svg>'
      }
    ])
    const offset = source.indexOf('world')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 80, y: 96, height: 12, kind: 'text' }]
    )
    const edited = commitRenderedDraft(applyDocumentTextInput(selected, 'typed '))

    const undone = applyEditorHistoryUndo(edited)

    expect(undone.source).toBe(source)
    expect(undone.workspace.files[undone.workspace.mainFilePath]?.contents).toBe(source)
    expect(undone.workspace.sourceRevision).toBe(edited.workspace.sourceRevision + 1)
    expect(undone.workspace.renderGeneration).toBe(edited.workspace.renderGeneration)
    expect(undone.preview).toBe(edited.preview)
    expect(undone.compileStatus).toBe('success')
    expect(undone.history.undoStack).toHaveLength(0)
    expect(undone.history.redoStack).toHaveLength(1)
    expect(undone.selectedRenderedPositions).toEqual([])
    expect(undone.selectedSourceRange).toEqual(createSourceRangeForOffsets(undone, offset))
  })

  test('redo reapplies a document source patch and restores the edited caret', () => {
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
    const edited = commitRenderedDraft(applyDocumentTextInput(selected, 'typed '))
    const undone = applyEditorHistoryUndo(edited)

    const redone = applyEditorHistoryRedo(undone)

    expect(redone.source).toBe('Hello typed world.\n')
    expect(redone.workspace.files[redone.workspace.mainFilePath]?.contents).toBe(
      'Hello typed world.\n'
    )
    expect(redone.workspace.sourceRevision).toBe(undone.workspace.sourceRevision + 1)
    expect(redone.history.undoStack).toHaveLength(1)
    expect(redone.history.redoStack).toHaveLength(0)
    expect(redone.selectedRenderedPositions).toEqual([])
    expect(redone.selectedSourceRange).toEqual(
      createSourceRangeForOffsets(redone, offset + 'typed '.length)
    )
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

  test('starts a new ordinary input undo transaction after the document caret moves', () => {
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

    const first = commitRenderedDraft(applyDocumentTextInput(selected, 'a'))
    const moved = applySelectedSourceRange(first, createSourceRangeForOffsets(first, 0))
    const second = commitRenderedDraft(applyDocumentTextInput(moved, 'b'))

    expect(second.source).toBe('bHello aworld.\n')
    expect(second.history.undoStack).toHaveLength(2)
    expect(second.history.undoStack[0]).toMatchObject({
      historyGroup: 'document-text-input',
      patch: { before: source, after: 'Hello aworld.\n' }
    })
    expect(second.history.undoStack[1]).toMatchObject({
      historyGroup: 'document-text-input',
      patch: { before: 'Hello aworld.\n', after: 'bHello aworld.\n' }
    })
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

  test('undo and redo are no-ops when the matching history stack is empty', () => {
    const state = createInitialEditorState('Text.\n')

    expect(applyEditorHistoryUndo(state)).toBe(state)
    expect(applyEditorHistoryRedo(state)).toBe(state)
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

  test('source editor cursor movement does not become document target feedback', () => {
    const source = 'Alpha\n#rect()\nBeta\n'
    const rendered = applySelectedRenderedSelectionBoxes(
      applyDocumentStructureSelectionRange(
        activateDocumentEditingSurface(setEditorMode(createInitialEditorState(source), 'split')),
        createSourceRangeForOffsets(
          createInitialEditorState(source),
          source.indexOf('#rect'),
          source.indexOf('\nBeta')
        ),
        {
          enteredByDirection: 'down',
          originKind: 'text-caret',
          originRange: createSourceRangeForOffsets(
            createInitialEditorState(source),
            source.indexOf('Alpha')
          )
        }
      ),
      [{ pageIndex: 0, x: 80, y: 96, width: 40, height: 16 }]
    )
    const sourceActive = activateSourceEditingSurface(rendered)
    const sourceCaret = createSourceRangeForOffsets(sourceActive, source.indexOf('Beta'))

    const nextState = applySourceEditorSelection(sourceActive, sourceCaret)

    expect(nextState.activeEditingSurface).toBe('source')
    expect(nextState.selectedSourceRange).toBeNull()
    expect(nextState.documentStructureSelectionReturnTarget).toBeNull()
    expect(nextState.documentInvisibleSourceTarget).toBeNull()
    expect(nextState.documentProviderCoarseTarget).toBeNull()
    expect(nextState.selectedRenderedPositions).toEqual([])
    expect(nextState.selectedRenderedSelectionBoxes).toEqual([])
    expect(canResolveSelectedRenderedCaret(nextState)).toBe(false)
    expect(canResolveSelectedRenderedSelection(nextState)).toBe(false)
  })

  test('maps Typst page coordinates to overlay percentages', () => {
    expect(
      createPageOverlayPoint({
        pagePoint: { x: 129.5, y: 96.25 },
        pageSize: { width: 595, height: 842 }
      })
    ).toEqual({
      leftPercent: (129.5 / 595) * 100,
      topPercent: (96.25 / 842) * 100
    })
  })

  test('maps a provider caret baseline and font height to overlay box percentages', () => {
    expect(
      createPageOverlayCaretBox({
        position: { pageIndex: 0, x: 129.5, y: 96.25, height: 13, kind: 'text' },
        pageSize: { width: 595, height: 842 }
      })
    ).toEqual({
      leftPercent: (129.5 / 595) * 100,
      topPercent: ((96.25 - 13) / 842) * 100,
      heightPercent: (13 / 842) * 100
    })
  })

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

function createSourceRangeForOffsets(
  state: EditorState,
  startOffset: number,
  endOffset = startOffset
): NonNullable<EditorState['selectedSourceRange']> {
  return {
    filePath: state.workspace.mainFilePath,
    start: createSourcePositionForOffset(state, startOffset),
    end: createSourcePositionForOffset(state, endOffset)
  }
}

function createSourceRangeForFileOffsets(
  source: string,
  filePath: string,
  startOffset: number,
  endOffset = startOffset
): NonNullable<EditorState['selectedSourceRange']> {
  return {
    filePath,
    start: createSourcePositionForFileOffset(source, filePath, startOffset),
    end: createSourcePositionForFileOffset(source, filePath, endOffset)
  }
}

function withWorkspaceFile(
  state: EditorState,
  filePath: string,
  contents: string
): EditorState {
  return {
    ...state,
    workspace: {
      ...state.workspace,
      files: {
        ...state.workspace.files,
        [filePath]: { path: filePath, contents }
      }
    }
  }
}

function commitRenderedDraft(state: EditorState): EditorState {
  return applyRenderedSvgPages(state, [
    {
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }
  ])
}

function createSourcePositionForOffset(
  state: EditorState,
  offset: number
): NonNullable<EditorState['selectedSourceRange']>['start'] {
  const prefix = state.source.slice(0, offset)
  const lastLineBreak = prefix.lastIndexOf('\n')

  return {
    path: state.workspace.mainFilePath,
    line: prefix.split('\n').length - 1,
    column: lastLineBreak === -1 ? offset : offset - lastLineBreak - 1,
    offset
  }
}

function createSourcePositionForFileOffset(
  source: string,
  path: string,
  offset: number
): NonNullable<EditorState['selectedSourceRange']>['start'] {
  const prefix = source.slice(0, offset)
  const lastLineBreak = prefix.lastIndexOf('\n')

  return {
    path,
    line: prefix.split('\n').length - 1,
    column: lastLineBreak === -1 ? offset : offset - lastLineBreak - 1,
    offset
  }
}
