import { describe, expect, test } from 'vitest'

import {
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState
} from './editor-state'
import type { EditorState } from './editor-state'
import {
  applySourceLensTextInput,
  createCodeTriggerSourceLensDraft,
  createInlineMathTriggerSourceLensDraft,
  createReferenceTriggerSourceLensDraft
} from './source-lens'

describe('source lens triggers', () => {
  test('inserts a newline into the source lens draft at the current selection', () => {
    expect(
      applySourceLensTextInput({
        value: '#set text(size: 12pt)',
        selection: { start: 1, end: 1 },
        text: '\n'
      })
    ).toEqual({
      value: '#\nset text(size: 12pt)',
      selection: { start: 2, end: 2 }
    })

    expect(
      applySourceLensTextInput({
        value: '@old-label',
        selection: { start: 1, end: 'old'.length + 1 },
        text: '\n'
      })
    ).toEqual({
      value: '@\n-label',
      selection: { start: 2, end: 2 }
    })
  })

  test('creates an inline math trigger draft from a provider-backed document text caret', () => {
    const source = 'Before after.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Before after.</text></svg>'
      }
    ])
    const offset = source.indexOf('after')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )

    expect(createInlineMathTriggerSourceLensDraft(selected)).toEqual({
      range: createSourceRangeForOffsets(rendered, offset),
      value: '$$',
      originalValue: '',
      anchorBoxes: [{ pageIndex: 0, x: 118, y: 96, width: 2, height: 16 }],
      sourceRevision: rendered.workspace.sourceRevision,
      initialSelection: { start: 1, end: 1 },
      commitOnEnter: true,
      triggerKind: 'inline-math'
    })
  })

  test('creates a code trigger draft from a provider-backed document text caret', () => {
    const source = 'Before after.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Before after.</text></svg>'
      }
    ])
    const offset = source.indexOf('after')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )

    expect(createCodeTriggerSourceLensDraft(selected)).toEqual({
      range: createSourceRangeForOffsets(rendered, offset),
      value: '#',
      originalValue: '',
      anchorBoxes: [{ pageIndex: 0, x: 118, y: 96, width: 2, height: 16 }],
      sourceRevision: rendered.workspace.sourceRevision,
      initialSelection: { start: 1, end: 1 },
      commitOnEnter: true,
      triggerKind: 'code'
    })
  })

  test('creates a reference trigger draft from a provider-backed document text caret', () => {
    const source = 'Before after.\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Before after.</text></svg>'
      }
    ])
    const offset = source.indexOf('after')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 118, y: 96, height: 16, kind: 'text' }]
    )

    expect(createReferenceTriggerSourceLensDraft(selected)).toEqual({
      range: createSourceRangeForOffsets(rendered, offset),
      value: '@',
      originalValue: '',
      anchorBoxes: [{ pageIndex: 0, x: 118, y: 96, width: 2, height: 16 }],
      sourceRevision: rendered.workspace.sourceRevision,
      initialSelection: { start: 1, end: 1 },
      commitOnEnter: true,
      triggerKind: 'reference'
    })
  })

  test('does not create an inline math trigger draft for structure selections', () => {
    const source = '#rect(width: 40pt, height: 20pt)\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="20" height="20" /></svg>'
      }
    ])
    const offset = source.indexOf('rect')
    const selected = applySelectedRenderedPositions(
      applySelectedSourceRange(rendered, createSourceRangeForOffsets(rendered, offset)),
      [{ pageIndex: 0, x: 72, y: 120, height: 20, kind: 'element' }]
    )

    expect(createInlineMathTriggerSourceLensDraft(selected)).toBeNull()
    expect(createCodeTriggerSourceLensDraft(selected)).toBeNull()
    expect(createReferenceTriggerSourceLensDraft(selected)).toBeNull()
  })
})

function createSourceRangeForOffsets(
  state: EditorState,
  startOffset: number,
  endOffset = startOffset
): NonNullable<EditorState['selectedSourceRange']> {
  return {
    filePath: state.workspace.mainFilePath,
    start: createSourcePositionForOffset(state, startOffset),
    end: createSourcePositionForOffset(state, endOffset)
  }
}

function createSourcePositionForOffset(
  state: EditorState,
  offset: number
): NonNullable<EditorState['selectedSourceRange']>['start'] {
  const sourceBeforeOffset = state.source.slice(0, offset)
  const lines = sourceBeforeOffset.split('\n')

  return {
    path: state.workspace.mainFilePath,
    offset,
    line: lines.length - 1,
    column: lines.at(-1)?.length ?? 0
  }
}
