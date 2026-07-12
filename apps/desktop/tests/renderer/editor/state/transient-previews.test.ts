import { describe, expect, test } from 'vitest'

import {
  applyIncrementalSvgRenderResult,
  applySourceLensPreviewDraft,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createInitialEditorState,
  markEditorCompileFailed
} from '../../../../src/renderer/src/editor/state'
import { createCollapsedSourceRange } from '../../../../src/renderer/src/editor/source-text'
import { readWorkspaceMainSource } from '../../../../src/renderer/src/editor/workspace-source'

describe('orthogonal transient preview state', () => {
  test('derives compile input without modifying canonical workspace source', () => {
    const state = createInitialEditorState('Main')
    const caret = createCollapsedSourceRange({
      source: readWorkspaceMainSource(state.workspace),
      mainFilePath: state.workspace.mainFilePath,
      offset: readWorkspaceMainSource(state.workspace).length
    })
    const previewState = {
      ...state,
      documentComposition: {
        kind: 'document-composition-preview' as const,
        sessionId: 1,
        filePath: state.workspace.mainFilePath,
        originalSource: 'Main',
        draftSource: 'Main候选',
        sourceRange: caret,
        selectedSourceRange: caret,
        originalPreview: state.preview,
        originalRenderGeneration: state.workspace.renderGeneration,
        originalCompileStatus: state.compileStatus,
        originalSelectedRenderedPositions: [],
        originalSelectedRenderedSelectionBoxes: []
      },
      documentAnchor: {
        kind: 'document-anchor-preview' as const,
        selectedSourceRange: caret,
        anchorSource: 'Main候选\u00A0'
      }
    }

    const compileWorkspace = createEditorCompileWorkspace(previewState)

    expect(readWorkspaceMainSource(previewState.workspace)).toBe('Main')
    expect(previewState.workspace.files[state.workspace.mainFilePath]?.contents).toBe('Main')
    expect(compileWorkspace.files[state.workspace.mainFilePath]?.contents).toBe(
      'Main候选\u00A0'
    )
    expect(compileWorkspace.sourceRevision).toBe(state.workspace.sourceRevision + 1)
    expect(createEditorCompileRequestKey(previewState)).not.toBe(
      createEditorCompileRequestKey(state)
    )
  })

  test('rejects compile results from an identical but closed source lens session', () => {
    const state = createInitialEditorState('Main')
    const caret = createCollapsedSourceRange({
      source: readWorkspaceMainSource(state.workspace),
      mainFilePath: state.workspace.mainFilePath,
      offset: readWorkspaceMainSource(state.workspace).length
    })
    const firstSession = applySourceLensPreviewDraft(state, {
      sessionId: 1,
      range: caret,
      replacement: '$x$'
    })
    const reopenedSession = applySourceLensPreviewDraft(state, {
      sessionId: 2,
      range: caret,
      replacement: '$x$'
    })

    expect(createEditorCompileWorkspace(firstSession)).toEqual(
      createEditorCompileWorkspace(reopenedSession)
    )
    expect(createEditorCompileRequestKey(firstSession)).not.toBe(
      createEditorCompileRequestKey(reopenedSession)
    )
  })

  test('keeps every rapid source lens value as a fresh compile-only preview', () => {
    const state = createInitialEditorState('Before after')
    const caret = createCollapsedSourceRange({
      source: readWorkspaceMainSource(state.workspace),
      mainFilePath: state.workspace.mainFilePath,
      offset: 'Before'.length
    })
    const first = applySourceLensPreviewDraft(state, {
      sessionId: 1,
      range: caret,
      replacement: '$x$'
    })
    const firstRequestKey = createEditorCompileRequestKey(first)
    const firstRendered = applyIncrementalSvgRenderResult(first, {
      sourceRevision: state.workspace.sourceRevision + 1,
      pages: [{
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        pageOffset: { x: 0, y: 0 }
      }]
    })
    const second = applySourceLensPreviewDraft(firstRendered, {
      sessionId: 1,
      range: caret,
      replacement: '$x + y$'
    })

    expect(readWorkspaceMainSource(second.workspace)).toBe('Before after')
    expect(createEditorCompileWorkspace(first).files[state.workspace.mainFilePath]?.contents)
      .toBe('Before$x$ after')
    expect(createEditorCompileWorkspace(second).files[state.workspace.mainFilePath]?.contents)
      .toBe('Before$x + y$ after')
    expect(createEditorCompileRequestKey(second)).not.toBe(firstRequestKey)
    expect(second.sourceLensPreview?.originalSource).toBe('Before after')
    expect(second.compileStatus).toBe('compiling')

    const invalid = applySourceLensPreviewDraft(firstRendered, {
      sessionId: 1,
      range: caret,
      replacement: '$unknown$'
    })
    const failed = markEditorCompileFailed(invalid, 'unknown variable: unknown')
    const recovered = applySourceLensPreviewDraft(failed, {
      sessionId: 1,
      range: caret,
      replacement: '$x + y + z$'
    })
    expect(failed.preview).toBe(firstRendered.preview)
    expect(failed.compileStatus).toBe('failed')
    expect(createEditorCompileWorkspace(recovered).files[state.workspace.mainFilePath]?.contents)
      .toBe('Before$x + y + z$ after')
    expect(recovered.compileStatus).toBe('compiling')
  })
})
