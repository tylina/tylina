import { describe, expect, test } from 'vitest'

import {
  applySelectedSourceRange,
  createDocumentAnchorFrameProbe,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createInitialEditorState,
  guardDocumentAnchorPageCount,
  rejectDocumentAnchorPageCountChange,
  resolveDocumentAnchorFramePresentation,
  type EditorState
} from '../../../../src/renderer/src/editor/state'
import { createSourceRangeForOffsets, readEditorMainSource } from './helpers'

describe('document anchor frame stability', () => {
  test('captures the exact canonical caret as part of the compile request', () => {
    const source = 'Paragraph\n\n'
    const state = createPendingCaretState(source, source.length)
    const workspace = createEditorCompileWorkspace(state)

    expect(createDocumentAnchorFrameProbe(state, {
      requestKey: createEditorCompileRequestKey(state),
      sourceRevision: workspace.sourceRevision
    })).toEqual(compileInput(state))
  })

  test('does not probe a selection or a transient preview compile', () => {
    const source = 'Paragraph\n\n'
    const caretState = createPendingCaretState(source, source.length)
    const selectedState = applySelectedSourceRange(
      caretState,
      createSourceRangeForOffsets(caretState, 0, source.length)
    )
    const anchorState = resolveDocumentAnchorFramePresentation(
      caretState,
      compileInput(caretState),
      null
    ).state

    expect(createDocumentAnchorFrameProbe(
      selectedState,
      compileIdentity(selectedState)
    )).toBeNull()
    expect(createDocumentAnchorFrameProbe(
      anchorState,
      compileIdentity(anchorState)
    )).toBeNull()
  })

  test('replaces a provider-confirmed empty canonical frame with an anchor frame', () => {
    const source = 'Paragraph\n\n'
    const state = createPendingCaretState(source, source.length)
    const input = compileInput(state)

    const decision = resolveDocumentAnchorFramePresentation(state, input, null)

    expect(decision.kind).toBe('replace-with-anchor')
    expect(decision.state.documentAnchor?.selectedSourceRange).toEqual(
      state.selectedSourceRange
    )
    expect(createEditorCompileWorkspace(decision.state).files[
      state.workspace.mainFilePath
    ]?.contents).toBe('Paragraph\n\n\u00A0')
    expect(readEditorMainSource(decision.state)).toBe(source)
    expect(createEditorCompileRequestKey(decision.state)).not.toBe(input.requestKey)
  })

  test('does not depend on the React compile-status render winning the provider race', () => {
    const source = 'Paragraph\n\n'
    const pendingState = createPendingCaretState(source, source.length)
    const input = compileInput(pendingState)
    const stateBeforeCompilingRender = {
      ...pendingState,
      compileStatus: 'success' as const
    }

    const decision = resolveDocumentAnchorFramePresentation(
      stateBeforeCompilingRender,
      input,
      null
    )

    expect(decision.kind).toBe('replace-with-anchor')
  })

  test('presents the canonical frame when the provider resolves a real target', () => {
    const source = 'Paragraph'
    const state = createPendingCaretState(source, source.length)
    const input = compileInput(state)

    const decision = resolveDocumentAnchorFramePresentation(state, input, {
      kind: 'text',
      range: createSourceRangeForOffsets(state, 0, source.length)
    })

    expect(decision).toEqual({ kind: 'present', state })
  })

  test('does not establish an anchor for a stale compile input', () => {
    const source = 'Paragraph\n\n'
    const state = createPendingCaretState(source, source.length)
    const staleInput = compileInput(state)
    const newerState = {
      ...state,
      workspace: {
        ...state.workspace,
        sourceRevision: state.workspace.sourceRevision + 1
      }
    }

    const decision = resolveDocumentAnchorFramePresentation(
      newerState,
      staleInput,
      null
    )

    expect(decision).toEqual({ kind: 'present', state: newerState })
  })

  test('does not establish an anchor after the caret moves on the same revision', () => {
    const source = 'Paragraph\n\n'
    const state = createPendingCaretState(source, source.length)
    const input = compileInput(state)
    const movedState = applySelectedSourceRange(
      state,
      createSourceRangeForOffsets(state, 0)
    )

    const decision = resolveDocumentAnchorFramePresentation(
      movedState,
      input,
      null
    )

    expect(decision).toEqual({ kind: 'present', state: movedState })
  })

  test('rejects only a guarded anchor that changes the physical page count', () => {
    const source = 'Paragraph\n\n'
    const pendingState = createPendingCaretState(source, source.length)
    const anchorState = resolveDocumentAnchorFramePresentation(
      pendingState,
      compileInput(pendingState),
      null
    ).state
    const guarded = guardDocumentAnchorPageCount(anchorState, 1)

    expect(rejectDocumentAnchorPageCountChange(guarded, 1)).toBeNull()
    expect(rejectDocumentAnchorPageCountChange(anchorState, 2)).toBeNull()
    expect(rejectDocumentAnchorPageCountChange(guarded, 2)).toMatchObject({
      documentAnchor: null,
      selectedSourceRange: null,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: []
    })
  })
})

function createPendingCaretState(source: string, offset: number) {
  const initial = createInitialEditorState(source)
  return {
    ...applySelectedSourceRange(initial, createSourceRangeForOffsets(initial, offset)),
    compileStatus: 'compiling' as const
  }
}

function compileInput(state: EditorState) {
  const workspace = createEditorCompileWorkspace(state)
  return {
    requestKey: createEditorCompileRequestKey(state),
    sourceRevision: workspace.sourceRevision,
    selectedSourceRange: state.selectedSourceRange!
  }
}

function compileIdentity(state: EditorState) {
  const workspace = createEditorCompileWorkspace(state)
  return {
    requestKey: createEditorCompileRequestKey(state),
    sourceRevision: workspace.sourceRevision
  }
}
