import { describe, expect, test } from 'vitest'

import {
  applyDocumentPlaceholderAnchorRange,
  applyDocumentPointTargetResolution,
  applyRenderedSvgPages,
  applySelectedSourceRange,
  createDocumentAnchorFrameProbe,
  createDocumentCaretMoveTargetRange,
  createDocumentTargetMoveContext,
  createEditorCompileRequestKey,
  createEditorCompileWorkspace,
  createInitialEditorState,
  guardDocumentAnchorPageCount,
  rejectDocumentAnchorPageCountChange,
  resolveDocumentAnchorFramePresentation,
  type EditorState
} from '../../../../../../packages/editor/src/editor/state'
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

  test('inherits the canonical physical page count for navigation-only anchors', () => {
    const source = 'Paragraph\n\n'
    const initial = createInitialEditorState(source)
    const rendered = applyRenderedSvgPages(initial, [renderedPage(0), renderedPage(1)])
    const firstRange = createSourceRangeForOffsets(rendered, source.length)
    const firstAnchor = applyDocumentPlaceholderAnchorRange(rendered, firstRange)

    expect(firstAnchor.documentAnchor?.expectedPageCount).toBe(2)

    const secondRange = createSourceRangeForOffsets(firstAnchor, 0)
    const secondAnchor = applyDocumentPlaceholderAnchorRange({
      ...firstAnchor,
      preview: {
        ...firstAnchor.preview,
        snapshot: {
          ...firstAnchor.preview.snapshot,
          sourceRevision: firstAnchor.workspace.sourceRevision + 1
        }
      }
    }, secondRange)

    expect(secondAnchor.documentAnchor?.expectedPageCount).toBe(2)
  })

  test('does not inherit stale preview page counts after a canonical source edit', () => {
    const source = 'Paragraph\n\n'
    const rendered = applyRenderedSvgPages(
      createInitialEditorState(source),
      [renderedPage(0), renderedPage(1)]
    )
    const edited = {
      ...rendered,
      workspace: {
        ...rendered.workspace,
        sourceRevision: rendered.workspace.sourceRevision + 1
      }
    }
    const anchored = applyDocumentPlaceholderAnchorRange(
      edited,
      createSourceRangeForOffsets(edited, source.length)
    )

    expect(anchored.documentAnchor?.expectedPageCount).toBeUndefined()
  })

  test('restores the previous stable caret when a guarded arrow anchor changes pages', () => {
    const source = 'First\n\nSecond\n\n'
    const initial = createInitialEditorState(source)
    const rendered = applyRenderedSvgPages(initial, [renderedPage(0)])
    const previousRange = createSourceRangeForOffsets(rendered, 'First'.length)
    const selected = applySelectedSourceRange(rendered, previousRange)
    const targetRange = createSourceRangeForOffsets(selected, 'First\n'.length)
    const anchored = applyDocumentPlaceholderAnchorRange(selected, targetRange, {
      pageCountMismatchDirection: 'down'
    })
    const rejected = rejectDocumentAnchorPageCountChange(anchored, 2)!

    expect(anchored.documentAnchor?.pageCountMismatchFallbackRange).toEqual(previousRange)
    expect(rejected).toMatchObject({
      documentAnchor: null,
      selectedSourceRange: previousRange,
      documentAnchorPageCountRecovery: {
        direction: 'down',
        skippedRange: targetRange,
        stableRange: previousRange
      }
    })
    expect(createDocumentCaretMoveTargetRange(rejected, 'down')?.start.offset)
      .toBe(source.indexOf('Second'))
    expect(createDocumentTargetMoveContext(rejected, 'down')).toEqual({
      selectedStartOffset: previousRange.start.offset,
      selectedEndOffset: previousRange.end.offset,
      originStartOffset: targetRange.start.offset,
      originEndOffset: targetRange.end.offset,
      direction: 'down'
    })
  })

  test('retains a rejected source caret for the next user-directed move', () => {
    const source = 'Paragraph\n\n#rect()[test]\n'
    const rendered = applyRenderedSvgPages(
      createInitialEditorState(source),
      [renderedPage(0)]
    )
    const caretRange = createSourceRangeForOffsets(rendered, source.indexOf('#rect'))
    const anchored = applyDocumentPlaceholderAnchorRange(
      applySelectedSourceRange(rendered, caretRange),
      caretRange,
      { pageCountMismatchFallbackRange: caretRange }
    )
    const rejected = rejectDocumentAnchorPageCountChange(anchored, 2)!

    expect(rejected.documentAnchorPageCountRecovery).toEqual({
      skippedRange: caretRange,
      stableRange: caretRange
    })
    expect(createDocumentCaretMoveTargetRange(rejected, 'left')?.start.offset)
      .toBe(caretRange.start.offset - 1)
    expect(createDocumentTargetMoveContext(rejected, 'left')).toEqual({
      selectedStartOffset: caretRange.start.offset,
      selectedEndOffset: caretRange.end.offset,
      originStartOffset: caretRange.start.offset,
      originEndOffset: caretRange.end.offset,
      direction: 'left'
    })
  })

  test('restores provider-owned invisible feedback while skipping a rejected anchor', () => {
    const source = '#pagebreak(weak: true)\nNext'
    const rendered = applyRenderedSvgPages(
      createInitialEditorState(source),
      [renderedPage(0)]
    )
    const invisibleRange = createSourceRangeForOffsets(
      rendered,
      0,
      '#pagebreak(weak: true)'.length
    )
    const returnRange = createSourceRangeForOffsets(rendered, 0)
    const invisible = applyDocumentPointTargetResolution(
      rendered,
      returnRange,
      { kind: 'invisibleSource', range: invisibleRange }
    )
    const anchored = applyDocumentPlaceholderAnchorRange(
      {
        ...invisible,
        documentInvisibleSourceTarget: {
          ...invisible.documentInvisibleSourceTarget!,
          enteredByDirection: 'up',
          returnRange,
          anchorBoxes: [
            { pageIndex: 0, x: 20, y: 30, width: 2, height: 12 }
          ]
        }
      },
      createSourceRangeForOffsets(rendered, source.length),
      { pageCountMismatchDirection: 'up' }
    )
    const rejected = rejectDocumentAnchorPageCountChange(anchored, 2)!

    expect(rejected.documentInvisibleSourceTarget).toMatchObject({
      range: invisibleRange,
      returnRange,
      anchorBoxes: [{ pageIndex: 0, x: 20, y: 30, width: 2, height: 12 }]
    })
    expect(rejected.selectedSourceRange).toEqual(invisibleRange)
    expect(createDocumentCaretMoveTargetRange(rejected, 'up')?.start.offset)
      .toBe('Next'.length)
    expect(createDocumentCaretMoveTargetRange({
      ...rejected,
      documentAnchorPageCountRecovery: null
    }, 'up')?.start.offset).toBe(0)
  })
})

function renderedPage(pageIndex: number) {
  return {
    pageIndex,
    pageSize: { width: 160, height: 90 },
    pageOffset: { x: 0, y: pageIndex * 95 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" />'
  }
}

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
