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
  createSourceRangeForFileOffsets,
  withWorkspaceFile
} from './helpers'

describe('desktop editor workspace source state', () => {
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


})
