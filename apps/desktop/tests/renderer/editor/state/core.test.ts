import { describe, expect, test, vi } from 'vitest'

import {
  TYLINA_RENDERED_EVENT,
  applyDocumentDragSelection,
  applyDocumentDoubleClickSelection,
  applyDocumentBlankPointPlaceholderAnchor,
  applyDocumentShiftClickSelection,
  applyDocumentCaretMove,
  applyDocumentStructureSelectionRange,
  applyDocumentTargetMoveIntent,
  applyDocumentSelectionMove,
  applyIncrementalSvgRenderResult,
  activateDocumentEditingSurface,
  activateSourceEditingSurface,
  applySourceEditorSelection,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  applySourceLensPreviewDraft,
  cancelSourceLensPreviewDraft,
  canApplyResolvedDocumentDragSelection,
  canResolveSelectedRenderedCaret,
  canResolveSelectedRenderedSelection,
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
} from '../../../../src/renderer/src/editor/state'
import type { EditorState } from '../../../../src/renderer/src/editor/state'
import {
  createSourceRangeForOffsets,
  withWorkspaceFile
} from './helpers'

describe('desktop editor core state', () => {
  test('starts an empty loading document with a preview-only caret anchor', () => {
    const state = createInitialLoadingEditorState('')
    const mainFilePath = state.workspace.mainFilePath

    expect(state.selectedSourceRange).toMatchObject({
      filePath: mainFilePath,
      start: { path: mainFilePath, offset: 0 },
      end: { path: mainFilePath, offset: 0 }
    })
    expect(state.documentAnchor).toMatchObject({
      kind: 'document-anchor-preview',
      anchorSource: '\u00A0'
    })
    expect(state.workspace.files[mainFilePath]?.contents).toBe('')
    expect(createEditorCompileWorkspace(state).files[mainFilePath]?.contents).toBe('\u00A0')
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
    expect(escapedState?.documentAnchor?.kind).toBe('document-anchor-preview')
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

  test('opens any managed text file in Source but still rejects missing files', () => {
    const state = withWorkspaceFile(
      createInitialEditorState('= Main\n'),
      '/untitled/readme.md',
      '# Notes\n'
    )
    expect(openEditorSourceFile(state, '/untitled/missing.typ')).toBe(state)
    expect(openEditorSourceFile(state, '/untitled/readme.md')).toMatchObject({
      mode: 'split',
      activeEditingSurface: 'source',
      activeSourceFilePath: '/untitled/readme.md'
    })
  })
})
