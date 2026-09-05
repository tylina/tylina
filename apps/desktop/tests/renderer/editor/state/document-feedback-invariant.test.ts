import { describe, expect, test } from 'vitest'

import {
  applyDocumentCaretMove,
  applyDocumentDeletionTargetResolution,
  applyDocumentPointTargetResolution,
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedRenderedSelectionBoxes,
  applySelectedSourceRange,
  assertDocumentFeedbackInvariant,
  createInitialEditorState,
  createInitialLoadingEditorState,
  inspectDocumentFeedbackInvariant,
  setEditorMode,
  type EditorState,
  type Mode
} from '../../../../../../packages/editor/src/editor/state'
import { createSourceRangeForOffsets } from './helpers'

describe('Document feedback invariant', () => {
  test.each(['document', 'split'] as const)(
    'uses the same caret and selection ownership in %s mode',
    (mode) => {
      const caret = createCurrentCaret(mode)
      const selectionRange = createSourceRangeForOffsets(caret, 0, 5)
      const selection = applySelectedRenderedSelectionBoxes(
        applySelectedSourceRange(caret, selectionRange),
        [{ pageIndex: 0, x: 20, y: 30, width: 40, height: 12 }]
      )

      expect(inspectDocumentFeedbackInvariant(caret)).toMatchObject({
        status: 'owned',
        feedback: { kind: 'text-caret', projection: 'current' }
      })
      expect(inspectDocumentFeedbackInvariant(selection)).toMatchObject({
        status: 'owned',
        feedback: { kind: 'visible-selection', projection: 'current' }
      })
      expect(() => assertDocumentFeedbackInvariant(caret)).not.toThrow()
      expect(() => assertDocumentFeedbackInvariant(selection)).not.toThrow()
    }
  )

  test('keeps a canonical owner while click, arrow, delete, and remapping are pending', () => {
    const caret = createCurrentCaret('document')
    const clickedRange = createSourceRangeForOffsets(caret, 1)
    const clicked = applyDocumentPointTargetResolution(caret, clickedRange, {
      kind: 'text',
      range: clickedRange
    })
    const moved = applyDocumentCaretMove(caret, 'right')
    const structureRange = createSourceRangeForOffsets(caret, 0, 5)
    const deletionSelected = applyDocumentDeletionTargetResolution(
      caret,
      'delete',
      { kind: 'visibleStructure', range: structureRange }
    )

    for (const state of [clicked, moved, deletionSelected]) {
      expect(inspectDocumentFeedbackInvariant(state)).toMatchObject({
        status: 'owned',
        feedback: { projection: 'pending' }
      })
      expect(() => assertDocumentFeedbackInvariant(state)).not.toThrow()
    }
    expect(inspectDocumentFeedbackInvariant(deletionSelected)).toMatchObject({
      feedback: { kind: 'visible-selection' }
    })

    const remapped = applySelectedRenderedPositions(moved, [
      { pageIndex: 0, x: 36, y: 30, height: 12, kind: 'text' }
    ])
    expect(inspectDocumentFeedbackInvariant(remapped)).toMatchObject({
      status: 'owned',
      feedback: { kind: 'text-caret', projection: 'current' }
    })
  })

  test('distinguishes current, pending, and last-known projections during input and compile', () => {
    const caret = createCurrentCaret('document')
    const filePath = caret.workspace.mainFilePath
    const source = caret.workspace.files[filePath]!.contents
    const nextSource = `${source.slice(0, 2)}x${source.slice(2)}`
    const inputPending: EditorState = {
      ...caret,
      workspace: {
        ...caret.workspace,
        sourceRevision: caret.workspace.sourceRevision + 1,
        files: {
          ...caret.workspace.files,
          [filePath]: { path: filePath, contents: nextSource }
        }
      },
      compileStatus: 'compiling',
      selectedSourceRange: createSourceRangeForOffsets(
        {
          ...caret,
          workspace: {
            ...caret.workspace,
            files: {
              ...caret.workspace.files,
              [filePath]: { path: filePath, contents: nextSource }
            }
          }
        },
        3
      )
    }

    expect(inspectDocumentFeedbackInvariant(inputPending)).toMatchObject({
      status: 'owned',
      feedback: { kind: 'text-caret', projection: 'last-known' }
    })

    const compiled = applyRenderedSvgPages(inputPending, [page()])
    expect(inspectDocumentFeedbackInvariant(compiled)).toMatchObject({
      status: 'owned',
      feedback: { kind: 'text-caret', projection: 'pending' }
    })
    expect(() => assertDocumentFeedbackInvariant(compiled)).not.toThrow()
  })

  test('owns empty documents through a preview-only placeholder before and after mapping', () => {
    const pending = createInitialLoadingEditorState('')
    const compiled = applyRenderedSvgPages(pending, [page()])
    const mapped = applySelectedRenderedPositions(compiled, [
      { pageIndex: 0, x: 20, y: 30, height: 12, kind: 'text' }
    ])

    expect(inspectDocumentFeedbackInvariant(pending)).toMatchObject({
      status: 'owned',
      feedback: { kind: 'placeholder-anchor', projection: 'pending' }
    })
    expect(inspectDocumentFeedbackInvariant(mapped)).toMatchObject({
      status: 'owned',
      feedback: { kind: 'placeholder-anchor', projection: 'current' }
    })
    expect(mapped.workspace.files[mapped.workspace.mainFilePath]?.contents).toBe('')
  })

  test.each([
    ['invisibleSource', 'invisible-source'],
    ['providerCoarse', 'provider-coarse']
  ] as const)('uses provider-owned %s feedback without rendered geometry', (targetKind, feedbackKind) => {
    const caret = createCurrentCaret('document')
    const range = createSourceRangeForOffsets(caret, 0, 5)
    const state = applyDocumentPointTargetResolution(caret, range, {
      kind: targetKind,
      range
    })

    expect(inspectDocumentFeedbackInvariant(state)).toMatchObject({
      status: 'owned',
      feedback: { kind: feedbackKind, projection: 'not-required' }
    })
  })

  test('treats an open Lens as the sole feedback owner', () => {
    const caret = createCurrentCaret('document')

    expect(inspectDocumentFeedbackInvariant(caret, { sourceLensActive: true }))
      .toMatchObject({
        status: 'owned',
        feedback: { kind: 'source-lens', projection: 'not-required' }
      })
  })

  test('reports missing and contradictory active Document feedback', () => {
    const unowned = createInitialEditorState('Alpha')
    const caret = createCurrentCaret('document')
    const conflict: EditorState = {
      ...caret,
      selectedRenderedSelectionBoxes: [
        { pageIndex: 0, x: 20, y: 30, width: 40, height: 12 }
      ]
    }

    expect(inspectDocumentFeedbackInvariant(unowned)).toEqual({
      status: 'unowned',
      issues: ['active Document has no canonical source selection']
    })
    expect(inspectDocumentFeedbackInvariant(conflict)).toMatchObject({ status: 'conflict' })
    expect(() => assertDocumentFeedbackInvariant(unowned)).toThrow(/no canonical source selection/u)
    expect(() => assertDocumentFeedbackInvariant(conflict)).toThrow(/both active/u)
  })

  test('does not assert Document feedback while another editing surface owns focus', () => {
    const state = {
      ...createInitialEditorState('Alpha'),
      mode: 'source' as const,
      activeEditingSurface: 'source' as const
    }

    expect(inspectDocumentFeedbackInvariant(state)).toEqual({ status: 'inactive' })
    expect(() => assertDocumentFeedbackInvariant(state)).not.toThrow()
  })
})

function createCurrentCaret(mode: Extract<Mode, 'document' | 'split'>): EditorState {
  const source = 'Alpha Beta'
  const rendered = setEditorMode(
    applyRenderedSvgPages(createInitialEditorState(source), [page()]),
    mode
  )
  return applySelectedRenderedPositions(
    applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, 2)),
    [{ pageIndex: 0, x: 30, y: 30, height: 12, kind: 'text' }]
  )
}

function page() {
  return {
    pageIndex: 0,
    pageSize: { width: 595, height: 842 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
  }
}
