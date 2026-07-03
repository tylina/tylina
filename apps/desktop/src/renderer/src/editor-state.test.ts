import { describe, expect, test, vi } from 'vitest'

import {
  TYLINA_RENDERED_EVENT,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createCompileErrorSummary,
  createSourceSelectionForRange,
  createPagePointFromClientPoint,
  createPageOverlayCaretBox,
  createPageOverlayPoint,
  createRenderedHitForPagePoint,
  createInitialEditorState,
  createRenderedEventDetail,
  createTestModeSnapshot,
  emitRenderedEvent,
  markEditorCompileFailed,
  markEditorCompiling,
  updateEditorSource
} from './editor-state'

describe('desktop editor state', () => {
  test('starts as an explicit scaffold preview rather than a real Typst preview', () => {
    const state = createInitialEditorState()

    expect(state.compileStatus).toBe('scaffold')
    expect(state.preview.kind).toBe('scaffold')
    expect(state.workspace.mainFilePath).toBe('/untitled/main.typ')
    expect(createTestModeSnapshot(state)).toEqual({
      activeMode: 'document',
      compileStatus: 'scaffold',
      compileError: null,
      previewKind: 'scaffold',
      renderGeneration: 1,
      sourceRevision: 0,
      selectedSourceRange: null,
      selectedRenderedPositions: [],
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

  test('clears stale rendered positions when a new source range is selected', () => {
    const state = applySelectedRenderedPositions(createInitialEditorState(), [
      { pageIndex: 0, x: 129.5, y: 96.25, height: 13 }
    ])
    const range = {
      filePath: '/untitled/main.typ',
      start: { path: '/untitled/main.typ', line: 2, column: 0, offset: 10 },
      end: { path: '/untitled/main.typ', line: 2, column: 0, offset: 10 }
    }

    const nextState = applySelectedSourceRange(state, range)

    expect(nextState.selectedSourceRange).toEqual(range)
    expect(nextState.selectedRenderedPositions).toEqual([])
  })

  test('records provider rendered positions for the selected range overlay', () => {
    const state = createInitialEditorState()
    const nextState = applySelectedRenderedPositions(state, [
      { pageIndex: 0, x: 129.5, y: 96.25, height: 13 }
    ])

    expect(nextState.selectedRenderedPositions).toEqual([
      { pageIndex: 0, x: 129.5, y: 96.25, height: 13 }
    ])
    expect(createTestModeSnapshot(nextState).selectedRenderedPositions).toEqual([
      { pageIndex: 0, x: 129.5, y: 96.25, height: 13 }
    ])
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
        position: { pageIndex: 0, x: 129.5, y: 96.25, height: 13 },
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
      compileStatus: 'scaffold',
      compileError: null,
      previewKind: 'scaffold',
      renderGeneration: 1,
      sourceRevision: 0,
      selectedSourceRange: null,
      selectedRenderedPositions: [],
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
