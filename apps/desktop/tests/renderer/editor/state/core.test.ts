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
  withWorkspaceFile
} from './helpers'

describe('desktop editor core state', () => {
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


})
