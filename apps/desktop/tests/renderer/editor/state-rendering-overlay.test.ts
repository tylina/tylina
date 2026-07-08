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
  commitRenderedDraft
} from './state-helpers'

describe('desktop editor overlay rendering state', () => {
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


})
