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

describe('desktop editor document structure state', () => {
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


})
