import { describe, expect, test } from 'vitest'

import {
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createDocumentTargetAnchorCaretPositions,
  createInitialEditorState,
  shouldRetainDocumentInputBridgePlacement
} from '../../../../../packages/editor/src/editor/state'

describe('Document input bridge lifecycle', () => {
  test('retains the same input surface while an accepted caret waits for remapping', () => {
    const source = 'alpha'
    const rendered = applySelectedRenderedPositions(
      applySelectedSourceRange(
        applyRenderedSvgPages(createInitialEditorState(source), [
          {
            pageIndex: 0,
            pageSize: { width: 100, height: 100 },
            svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
          }
        ]),
        {
          filePath: '/untitled/main.typ',
          start: { path: '/untitled/main.typ', offset: 5, line: 0, column: 5 },
          end: { path: '/untitled/main.typ', offset: 5, line: 0, column: 5 }
        }
      ),
      [{ pageIndex: 0, x: 20, y: 20, height: 12, kind: 'text' }]
    )

    expect(shouldRetainDocumentInputBridgePlacement(rendered)).toBe(false)

    const waitingForMapping = {
      ...rendered,
      workspace: {
        ...rendered.workspace,
        sourceRevision: rendered.workspace.sourceRevision + 1
      },
      compileStatus: 'compiling' as const,
      selectedRenderedPositions: []
    }
    expect(shouldRetainDocumentInputBridgePlacement(waitingForMapping)).toBe(true)

    expect(
      shouldRetainDocumentInputBridgePlacement({
        ...waitingForMapping,
        mode: 'split',
        activeEditingSurface: 'source'
      })
    ).toBe(false)
    expect(
      shouldRetainDocumentInputBridgePlacement({
        ...waitingForMapping,
        activeEditingSurface: 'preamble'
      })
    ).toBe(false)
  })

  test('projects every provider-owned target anchor without moving it into canonical feedback', () => {
    const source = 'alpha\n#pause\nomega'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 100, height: 100 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
      }
    ])
    const range = {
      filePath: '/untitled/main.typ',
      start: { path: '/untitled/main.typ', offset: 6, line: 1, column: 0 },
      end: { path: '/untitled/main.typ', offset: 12, line: 1, column: 6 }
    }
    const invisible = {
      ...rendered,
      selectedSourceRange: range,
      selectedRenderedPositions: [],
      selectedRenderedSelectionBoxes: [],
      documentInvisibleSourceTarget: {
        enteredByDirection: 'down' as const,
        range,
        returnRange: {
          ...range,
          end: { ...range.start }
        },
        anchorBoxes: [
          { pageIndex: 0, x: 20, y: 20, width: 2, height: 12 },
          { pageIndex: 0, x: 40, y: 40, width: 2, height: 12 }
        ]
      }
    }

    expect(createDocumentTargetAnchorCaretPositions(invisible)).toEqual([
      { pageIndex: 0, x: 20, y: 20, height: 12, kind: 'text' },
      { pageIndex: 0, x: 40, y: 40, height: 12, kind: 'text' }
    ])
    expect(invisible.selectedRenderedPositions).toEqual([])
    expect(invisible.selectedRenderedSelectionBoxes).toEqual([])
    expect(shouldRetainDocumentInputBridgePlacement(invisible)).toBe(true)
  })
})
