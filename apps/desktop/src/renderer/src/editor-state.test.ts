import { describe, expect, test, vi } from 'vitest'

import {
  TYLINA_RENDERED_EVENT,
  applyRenderedSvgPages,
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
      previewKind: 'scaffold',
      renderGeneration: 1,
      sourceRevision: 0,
      selectedSourceRange: null,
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
      previewKind: 'scaffold',
      renderGeneration: 2,
      sourceRevision: 1
    })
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

  test('marks async Typst compile lifecycle without discarding the current preview', () => {
    const state = applyRenderedSvgPages(createInitialEditorState(), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
      }
    ])
    const compiling = markEditorCompiling(state)
    const failed = markEditorCompileFailed(compiling)

    expect(compiling.compileStatus).toBe('compiling')
    expect(compiling.preview).toBe(state.preview)
    expect(failed.compileStatus).toBe('failed')
    expect(failed.preview).toBe(state.preview)
  })

  test('rendered event detail exposes stable test-mode state without source text', () => {
    const detail = createRenderedEventDetail(createInitialEditorState())

    expect(detail).toEqual({
      activeMode: 'document',
      compileStatus: 'scaffold',
      previewKind: 'scaffold',
      renderGeneration: 1,
      sourceRevision: 0,
      selectedSourceRange: null,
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
