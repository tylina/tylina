import { describe, expect, test, vi } from 'vitest'

import {
  applyRenderedSvgPages,
  createInitialEditorState
} from '../../../src/renderer/src/editor/state'
import {
  canResolveSourceDocumentMirror,
  createSourceDocumentMirrorRequest,
  resolveSourceDocumentMirrorFeedback
} from '../../../src/renderer/src/document/use-rendered-source-feedback'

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
