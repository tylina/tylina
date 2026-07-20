import { describe, expect, test } from 'vitest'

import {
  applyRenderedSvgPages,
  canAcceptDocumentInput,
  createInitialEditorState
} from '../../../../src/renderer/src/editor/state'

describe('Document input ownership', () => {
  test('keeps native composition handlers while draft selection exceeds canonical source', () => {
    const initial = renderState(createInitialEditorState('中'))
    const filePath = initial.workspace.mainFilePath
    const sourceRange = {
      filePath,
      start: { path: filePath, offset: 1, line: 0, column: 1 },
      end: { path: filePath, offset: 1, line: 0, column: 1 }
    }
    const draftRange = {
      filePath,
      start: { path: filePath, offset: 2, line: 0, column: 2 },
      end: { path: filePath, offset: 2, line: 0, column: 2 }
    }
    const composing = {
      ...initial,
      selectedSourceRange: draftRange,
      documentComposition: {
        kind: 'document-composition-preview' as const,
        sessionId: 1,
        draftRevision: 1,
        filePath,
        originalSource: '中',
        draftSource: '中文',
        sourceRange,
        selectedSourceRange: draftRange,
        originalPreview: initial.preview,
        originalRenderGeneration: initial.workspace.renderGeneration,
        originalCompileStatus: initial.compileStatus,
        originalSelectedRenderedPositions: [],
        originalSelectedRenderedSelectionBoxes: []
      }
    }

    expect(canAcceptDocumentInput({
      state: composing,
      hasDocumentIntelligence: true,
      hasCanonicalSelection: false
    })).toBe(true)
  })

  test('does not enable ordinary Document input without a canonical selection', () => {
    expect(canAcceptDocumentInput({
      state: createInitialEditorState('中'),
      hasDocumentIntelligence: true,
      hasCanonicalSelection: false
    })).toBe(false)
  })
})

function renderState(state: ReturnType<typeof createInitialEditorState>) {
  return applyRenderedSvgPages(state, [
    {
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
    }
  ])
}
