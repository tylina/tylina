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

describe('desktop editor history state', () => {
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

  test('undo and redo are no-ops when the matching history stack is empty', () => {
    const state = createInitialEditorState('Text.\n')

    expect(applyEditorHistoryUndo(state)).toBe(state)
    expect(applyEditorHistoryRedo(state)).toBe(state)
  })


})
