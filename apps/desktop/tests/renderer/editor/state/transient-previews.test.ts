import { describe, expect, test } from 'vitest'

import {
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createInitialEditorState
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
})
