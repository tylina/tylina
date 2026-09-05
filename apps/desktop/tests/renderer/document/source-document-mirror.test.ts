import { describe, expect, test, vi } from 'vitest'

import {
  applyRenderedSvgPages,
  createInitialEditorState
} from '../../../../../packages/editor/src/editor/state'
import {
  canResolveSourceDocumentMirror,
  createSourceDocumentMirrorRequest,
  resolveSourceDocumentMirrorFeedback
} from '../../../../../packages/editor/src/document/use-rendered-source-feedback'

describe('Source to Document rendered feedback mirror', () => {
  test('maps a Source caret to a real rendered text caret without accepting element fallbacks', async () => {
    const state = sourceActiveRenderedState('Alpha')
    const request = createSourceDocumentMirrorRequest({
      workspaceRootPath: state.workspace.rootPath,
      filePath: state.workspace.mainFilePath,
      source: 'Alpha',
      selection: { start: 2, end: 2 }
    })!
    const renderedPositionsForSourceOffset = vi.fn(async () => [
      { pageIndex: 0, x: 42, y: 64, height: 16, kind: 'text' as const },
      { pageIndex: 0, x: 12, y: 20, height: 30, kind: 'element' as const }
    ])
    const renderedSelectionBoxesForSourceRange = vi.fn()

    expect(canResolveSourceDocumentMirror(state, request)).toBe(true)
    await expect(resolveSourceDocumentMirrorFeedback({
      renderedPositionsForSourceOffset,
      renderedSelectionBoxesForSourceRange
    }, state, request)).resolves.toEqual({
      positions: [{ pageIndex: 0, x: 42, y: 64, height: 16, kind: 'text' }],
      selectionBoxes: []
    })
    expect(renderedPositionsForSourceOffset).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath: state.workspace.mainFilePath,
      offset: 2
    })
    expect(renderedSelectionBoxesForSourceRange).not.toHaveBeenCalled()
  })

  test('maps a Source selection to provider selection boxes', async () => {
    const state = sourceActiveRenderedState('Alpha')
    const request = createSourceDocumentMirrorRequest({
      workspaceRootPath: state.workspace.rootPath,
      filePath: state.workspace.mainFilePath,
      source: 'Alpha',
      selection: { start: 1, end: 4 }
    })!
    const renderedPositionsForSourceOffset = vi.fn()
    const renderedSelectionBoxesForSourceRange = vi.fn(async () => [
      { pageIndex: 0, x: 30, y: 64, width: 36, height: 16 }
    ])

    await expect(resolveSourceDocumentMirrorFeedback({
      renderedPositionsForSourceOffset,
      renderedSelectionBoxesForSourceRange
    }, state, request)).resolves.toEqual({
      positions: [],
      selectionBoxes: [{ pageIndex: 0, x: 30, y: 64, width: 36, height: 16 }]
    })
    expect(renderedSelectionBoxesForSourceRange).toHaveBeenCalledWith({
      workspace: state.workspace,
      filePath: state.workspace.mainFilePath,
      startOffset: 1,
      endOffset: 4
    })
    expect(renderedPositionsForSourceOffset).not.toHaveBeenCalled()
  })

  test('keeps Source caret and selection mirrors near the previous Document page', async () => {
    const state = sourceActiveRenderedState('Heading')
    const caretRequest = createSourceDocumentMirrorRequest({
      workspaceRootPath: state.workspace.rootPath,
      filePath: state.workspace.mainFilePath,
      source: 'Heading',
      selection: { start: 3, end: 3 }
    })!
    const selectionRequest = createSourceDocumentMirrorRequest({
      workspaceRootPath: state.workspace.rootPath,
      filePath: state.workspace.mainFilePath,
      source: 'Heading',
      selection: { start: 1, end: 5 }
    })!
    const outlinePosition = {
      pageIndex: 0, x: 30, y: 50, height: 12, kind: 'text' as const
    }
    const bodyPosition = {
      pageIndex: 3, x: 60, y: 90, height: 20, kind: 'text' as const
    }
    const outlineBox = { pageIndex: 0, x: 30, y: 50, width: 70, height: 12 }
    const bodyBox = { pageIndex: 3, x: 60, y: 90, width: 100, height: 20 }
    const preference = {
      workspaceRootPath: state.workspace.rootPath,
      filePath: state.workspace.mainFilePath,
      offset: 3,
      pageIndex: 3,
      pagePoint: { x: 60, y: 80 },
      renderGeneration: state.workspace.renderGeneration,
      sourceRevision: state.workspace.sourceRevision
    }
    const provider = {
      renderedPositionsForSourceOffset: vi.fn(async () => [
        outlinePosition,
        bodyPosition
      ]),
      renderedSelectionBoxesForSourceRange: vi.fn(async () => [outlineBox, bodyBox])
    }

    await expect(resolveSourceDocumentMirrorFeedback(
      provider,
      state,
      caretRequest,
      preference
    )).resolves.toEqual({
      positions: [bodyPosition, outlinePosition],
      selectionBoxes: []
    })
    await expect(resolveSourceDocumentMirrorFeedback(
      provider,
      state,
      selectionRequest,
      preference
    )).resolves.toEqual({
      positions: [],
      selectionBoxes: [bodyBox, outlineBox]
    })
  })

  test('does not map against a pending or stale preview', () => {
    const state = sourceActiveRenderedState('Alpha')
    const request = createSourceDocumentMirrorRequest({
      workspaceRootPath: state.workspace.rootPath,
      filePath: state.workspace.mainFilePath,
      source: 'Alpha',
      selection: { start: 2, end: 2 }
    })!

    expect(canResolveSourceDocumentMirror({ ...state, compileStatus: 'compiling' }, request))
      .toBe(false)
    expect(canResolveSourceDocumentMirror({
      ...state,
      workspace: {
        ...state.workspace,
        files: {
          ...state.workspace.files,
          [state.workspace.mainFilePath]: {
            path: state.workspace.mainFilePath,
            contents: 'Alphab'
          }
        }
      }
    }, request)).toBe(false)
  })

  test('limits Tinymist mirror requests to Typst source files', () => {
    expect(createSourceDocumentMirrorRequest({
      workspaceRootPath: '/workspace',
      filePath: '/workspace/notes.md',
      source: '# Notes',
      selection: { start: 0, end: 1 }
    })).toBeNull()
  })
})

function sourceActiveRenderedState(source: string) {
  const rendered = applyRenderedSvgPages(createInitialEditorState(source), [{
    pageIndex: 0,
    pageSize: { width: 595, height: 842 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
  }])
  return {
    ...rendered,
    mode: 'split' as const,
    activeEditingSurface: 'source' as const
  }
}
