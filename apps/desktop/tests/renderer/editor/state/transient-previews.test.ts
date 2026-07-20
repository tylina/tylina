import { describe, expect, test } from 'vitest'

import {
  applyRenderedSvgPages,
  applySourceLensPreviewDraft,
  cancelSourceLensPreviewDraft,
  canResolveSelectedRenderedCaret,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createInitialEditorState
} from '../../../../src/renderer/src/editor/state'
import { createCollapsedSourceRange } from '../../../../src/renderer/src/editor/source-text'
import { readWorkspaceMainSource } from '../../../../src/renderer/src/editor/workspace-source'

describe('exclusive transient compile input ownership', () => {
  test('uses the foreground lens draft instead of a stale anchor or composition', () => {
    const state = createInitialEditorState('Main')
    const caret = createCollapsedSourceRange({
      source: readWorkspaceMainSource(state.workspace),
      mainFilePath: state.workspace.mainFilePath,
      offset: readWorkspaceMainSource(state.workspace).length
    })
    const anchoredState = {
      ...state,
      documentComposition: {
        kind: 'document-composition-preview' as const,
        sessionId: 1,
        draftRevision: 1,
        filePath: state.workspace.mainFilePath,
        originalSource: 'Main',
        draftSource: 'Main候选',
        sourceRange: caret,
        selectedSourceRange: caret,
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

    const previewState = applySourceLensPreviewDraft(anchoredState, {
      sessionId: 1,
      range: caret,
      replacement: '$x + y$'
    })
    const compileWorkspace = createEditorCompileWorkspace(previewState)

    expect(readWorkspaceMainSource(previewState.workspace)).toBe('Main')
    expect(previewState.workspace.files[state.workspace.mainFilePath]?.contents).toBe('Main')
    expect(previewState.documentComposition).toBeNull()
    expect(previewState.documentAnchor).toBeNull()
    expect(compileWorkspace.files[state.workspace.mainFilePath]?.contents).toBe('Main$x + y$')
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

  test('keeps render identity monotonic while restoring canonical input after Lens cancel', () => {
    const rendered = applyRenderedSvgPages(createInitialEditorState('Main'), [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }])
    const caret = createCollapsedSourceRange({
      source: 'Main',
      mainFilePath: rendered.workspace.mainFilePath,
      offset: 4
    })
    const draft = applySourceLensPreviewDraft(rendered, {
      sessionId: 1,
      range: caret,
      replacement: ' draft'
    })
    const draftRendered = applyRenderedSvgPages(draft, [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>draft</text></svg>'
    }])

    const cancelled = cancelSourceLensPreviewDraft(draftRendered)

    expect(cancelled.workspace.renderGeneration).toBe(
      draftRendered.workspace.renderGeneration
    )
    expect(cancelled.preview).toBe(draftRendered.preview)
    expect(cancelled.preview.snapshot.sourceRevision).toBe(
      cancelled.workspace.sourceRevision + 1
    )
    expect(cancelled.compileStatus).toBe('compiling')
    expect(canResolveSelectedRenderedCaret(cancelled)).toBe(false)
    expect(createEditorCompileRequestKey(cancelled)).toBe(
      createEditorCompileRequestKey(rendered)
    )
  })

  test('keys lens updates by a compact draft revision instead of the draft source', () => {
    const source = 'A'.repeat(100_000)
    const state = createInitialEditorState(source)
    const caret = createCollapsedSourceRange({
      source,
      mainFilePath: state.workspace.mainFilePath,
      offset: source.length
    })
    const firstDraft = applySourceLensPreviewDraft(state, {
      sessionId: 1,
      range: caret,
      replacement: 'B'
    })
    const secondDraft = applySourceLensPreviewDraft(firstDraft, {
      sessionId: 1,
      range: caret,
      replacement: 'C'
    })
    const firstKey = createEditorCompileRequestKey(firstDraft)
    const secondKey = createEditorCompileRequestKey(secondDraft)

    expect(firstDraft.sourceLensPreview?.draftRevision).toBe(1)
    expect(secondDraft.sourceLensPreview?.draftRevision).toBe(2)
    expect(secondKey).not.toBe(firstKey)
    expect(firstKey.length).toBeLessThan(200)
    expect(secondKey.length).toBeLessThan(200)
    expect(firstKey).not.toContain(source.slice(0, 1_000))
  })

  test('includes the workspace identity in the compile request key', () => {
    const state = createInitialEditorState('Main')
    const otherRoot = {
      ...state,
      workspace: {
        ...state.workspace,
        rootPath: '/another-workspace'
      }
    }

    expect(createEditorCompileRequestKey(otherRoot)).not.toBe(
      createEditorCompileRequestKey(state)
    )
  })
})
