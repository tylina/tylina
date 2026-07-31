import { describe, expect, test } from 'vitest'

import {
  applyRenderedSvgPages,
  applySelectedRenderedPositions,
  applySelectedSourceRange,
  createInitialEditorState,
  shouldRetainDocumentInputBridgePlacement
} from '../../../src/renderer/src/editor/state'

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
})
